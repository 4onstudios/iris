use portable_pty::{native_pty_system, CommandBuilder, PtyPair, PtySize};
use std::collections::{HashMap, VecDeque};
use std::env;
use std::fs;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc, Mutex,
};
use std::thread;
use std::time::Duration;
use tauri::{Emitter, Window};
use uuid::Uuid;

//
// Memory Ordering Strategy:
//
// This module uses atomic operations with the following memory ordering semantics:
//
// 1. SeqCst (Sequential Consistency) for stop_flag:
//    - Used for shutdown coordination between close() and reader thread
//    - Strongest ordering guarantees all threads see the same order of changes
//    - Performance impact is negligible for infrequent shutdown operations
//
// 2. Release/Acquire for paused flag:
//    - Release in pause_output/resume_output ensures buffer operations complete
//      before reader thread sees the flag change
//    - Acquire in reader thread ensures it sees buffer state from before the flag change
//    - Creates a happens-before relationship for buffer flush synchronization
//    - More efficient than SeqCst for this high-frequency operation
//
// These orderings prevent data races and ensure correct synchronization while
// maintaining good performance for the terminal output pipeline.
//

/// Initial PTY height in rows (lines).
/// Standard VT100 terminal height - commonly supported fallback size.
/// Frontend typically resizes PTY after initialization based on actual window size.
const DEFAULT_PTY_ROWS: u16 = 24;

/// Initial PTY width in columns (characters).
/// Standard VT100 terminal width - commonly supported fallback size.
/// Frontend typically resizes PTY after initialization based on actual window size.
const DEFAULT_PTY_COLS: u16 = 80;

/// Buffer size for reading PTY output in bytes.
/// 8KB balances memory usage with I/O efficiency - reduces system calls
/// while keeping memory overhead reasonable. Multiple of standard Unix page size (4KB).
const PTY_READ_BUFFER_SIZE: usize = 8192;

/// Maximum number of output chunks to buffer during reconnection.
/// Prevents unbounded memory growth if frontend fails to reconnect.
const MAX_OUTPUT_BUFFER_SIZE: usize = 1000;

/// Represents an active terminal session with a PTY (pseudo-terminal).
///
/// Each session maintains its own shell process, reader thread for output,
/// and writer for input. Sessions persist until explicitly closed via
/// [`TerminalManager::close`].
///
/// # Thread Safety
///
/// The session's writer and child process are wrapped in `Arc<Mutex<...>>`
/// to allow safe concurrent access from multiple threads.
pub struct TerminalSession {
    /// The PTY pair (master/slave) for terminal I/O
    pty_pair: PtyPair,
    /// The spawned shell process (wrapped for thread-safe access)
    child: Arc<Mutex<Box<dyn portable_pty::Child + Send>>>,
    /// Writer to send input to the terminal (wrapped for thread-safe access)
    writer: Arc<Mutex<Box<dyn Write + Send>>>,
    /// Flag to signal the reader thread to stop
    stop_flag: Arc<AtomicBool>,
    /// Flag to pause output emission during frontend reconnection
    paused: Arc<AtomicBool>,
    /// Buffer for output received while paused
    output_buffer: Arc<Mutex<VecDeque<String>>>,
    /// Exit notification retained until the frontend resumes a paused session
    pending_exit: Arc<Mutex<Option<serde_json::Value>>>,
    /// The window to emit events to (for flushing buffered output)
    window: Window,
    /// The terminal ID (for event naming)
    terminal_id_for_flush: String,
    /// Handle to the reader thread for proper cleanup and verification
    reader_thread: Arc<Mutex<Option<std::thread::JoinHandle<()>>>>,
}

/// Manages multiple terminal sessions for the application.
///
/// The `TerminalManager` is responsible for creating, tracking, and cleaning up
/// terminal sessions. Each session is identified by a unique UUID string.
///
/// # Session Persistence
///
/// Terminal sessions persist across method calls until explicitly closed.
/// This allows the frontend to reconnect to existing sessions after
/// component remounts.
///
/// # Thread Safety
///
/// The manager uses `Arc<Mutex<...>>` internally, making it safe to share
/// across threads and Tauri command handlers.
///
/// # Example
///
/// ```ignore
/// let manager = TerminalManager::new();
/// let id = manager.create_session(window, Some("/home/user".to_string()))?;
/// manager.write(&id, "ls -la\n")?;
/// manager.close(&id)?;
/// ```
pub struct TerminalManager {
    sessions: Arc<Mutex<HashMap<String, TerminalSession>>>,
}

fn cleanup_terminal_session(session: TerminalSession, terminal_id: String) {
    session.stop_flag.store(true, Ordering::SeqCst);

    // Close the PTY master handles before waiting so the shell and any
    // foreground child receive hangup/EOF and the reader can leave read().
    drop(session.writer);
    drop(session.pty_pair);

    if let Ok(mut child) = session.child.lock() {
        if let Err(e) = child.kill() {
            println!(
                "[terminal] {} failed to terminate process: {}",
                terminal_id, e
            );
        }

        if let Err(e) = child.wait() {
            println!(
                "[terminal] {} failed to reap process: {} (potential zombie)",
                terminal_id, e
            );
        }
    } else {
        println!(
            "[terminal] {} could not lock child process for cleanup",
            terminal_id
        );
    }

    if let Ok(mut thread_handle) = session.reader_thread.lock() {
        if let Some(handle) = thread_handle.take() {
            if let Err(e) = handle.join() {
                println!(
                    "[terminal] {} reader thread panicked during join: {:?}",
                    terminal_id, e
                );
            }
        }
    }

    if let Err(e) = cleanup_shell_integration_dir(&terminal_id) {
        println!(
            "[terminal] {} failed to clean integration dir: {}",
            terminal_id, e
        );
    }
}

fn shell_integration_parent_dir(base_tmp_dir: &Path) -> PathBuf {
    base_tmp_dir.join("iris-terminal-integration")
}

fn shell_integration_dir_for_terminal(base_tmp_dir: &Path, terminal_id: &str) -> PathBuf {
    shell_integration_parent_dir(base_tmp_dir).join(terminal_id)
}

fn create_shell_integration_dir(terminal_id: &str) -> Result<PathBuf, String> {
    let dir = shell_integration_dir_for_terminal(&env::temp_dir(), terminal_id);
    fs::create_dir_all(&dir)
        .map_err(|e| format!("Failed to create terminal integration dir: {}", e))?;
    Ok(dir)
}

fn cleanup_shell_integration_dir_at(base_tmp_dir: &Path, terminal_id: &str) -> Result<(), String> {
    let dir = shell_integration_dir_for_terminal(base_tmp_dir, terminal_id);
    if dir.exists() {
        fs::remove_dir_all(&dir)
            .map_err(|e| format!("Failed to remove terminal integration dir: {}", e))?;
    }

    // Best-effort cleanup for the predictable parent path.
    let parent = shell_integration_parent_dir(base_tmp_dir);
    if parent.exists() {
        match fs::remove_dir(&parent) {
            Ok(_) => {}
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => {}
            Err(err) if err.kind() == std::io::ErrorKind::DirectoryNotEmpty => {}
            Err(err) => {
                return Err(format!(
                    "Failed to remove terminal integration parent dir: {}",
                    err
                ));
            }
        }
    }

    Ok(())
}

fn cleanup_shell_integration_dir(terminal_id: &str) -> Result<(), String> {
    cleanup_shell_integration_dir_at(&env::temp_dir(), terminal_id)
}

fn write_shell_integration_file(path: &Path, content: &str) -> Result<(), String> {
    fs::write(path, content)
        .map_err(|e| format!("Failed to write terminal integration file: {}", e))
}

fn build_posix_integration_script() -> String {
    r#"
if [ -f "$HOME/.bashrc" ]; then
    . "$HOME/.bashrc"
fi

__iris_emit_command_line_signal() {
    local command_line escaped_command char index
    command_line="$(fc -ln -1 2>/dev/null)"
    command_line="${command_line%$'\n'}"
    [ -n "$command_line" ] || return

    escaped_command=""
    for ((index = 0; index < ${#command_line}; index++)); do
        char="${command_line:index:1}"
        case "$char" in
            \\) escaped_command+="\\\\" ;;
            ';') escaped_command+="\\x3b" ;;
            ' ') escaped_command+="\\x20" ;;
            $'\t') escaped_command+="\\x09" ;;
            $'\n') escaped_command+="\\x0a" ;;
            *) escaped_command+="$char" ;;
        esac
    done
    printf '\033]633;E;%s\007' "$escaped_command"
}

__iris_emit_completion_signal() {
    local exit_code=$?
    __iris_emit_command_line_signal
    printf '\033]633;D;%d\007' "$exit_code"
    printf '\033]633;P;Cwd=%s\007' "$PWD"
}

if [ -n "${PROMPT_COMMAND:-}" ]; then
    PROMPT_COMMAND="__iris_emit_completion_signal; ${PROMPT_COMMAND}"
else
    PROMPT_COMMAND="__iris_emit_completion_signal"
fi
"#
    .trim_start()
    .to_string()
}

fn build_zsh_integration_script() -> String {
    r#"
if [ -f "$HOME/.zshrc" ]; then
    . "$HOME/.zshrc"
fi

__iris_emit_command_line_signal() {
    emulate -L zsh
    local command_line="$1" escaped_command="" char

    for char in "${(@s::)command_line}"; do
        case "$char" in
            \\) escaped_command+="\\\\" ;;
            ';') escaped_command+="\\x3b" ;;
            ' ') escaped_command+="\\x20" ;;
            $'\t') escaped_command+="\\x09" ;;
            $'\n') escaped_command+="\\x0a" ;;
            *) escaped_command+="$char" ;;
        esac
    done
    printf '\033]633;E;%s\007' "$escaped_command"
}

__iris_command_output_start() {
    __iris_emit_command_line_signal "$1"
    printf '\033]633;C\007'
}

__iris_emit_completion_signal() {
    local exit_code=$?
    printf '\033]633;D;%d\007' "$exit_code"
    printf '\033]633;P;Cwd=%s\007' "$PWD"
}

typeset -ga precmd_functions
typeset -ga preexec_functions
precmd_functions+=(__iris_emit_completion_signal)
preexec_functions+=(__iris_command_output_start)
"#
    .trim_start()
    .to_string()
}

fn build_powershell_integration_script() -> String {
    r#"
function global:prompt {
    $exitCode = if ($?) { 0 } elseif ($null -ne $LASTEXITCODE) { [int]$LASTEXITCODE } else { 1 }
    # `e is only an escape character in PowerShell 6+. AIRIS launches
    # Windows PowerShell 5.1 by default, where it is rendered as a literal e.
    $escape = [char]27
    $bell = [char]7
    $command = Get-History -Count 1 | Select-Object -ExpandProperty CommandLine
    if ($command) {
        $escapedCommand = [regex]::Replace($command, '[\x00-\x20;\\]', {
            param($match)
            if ($match.Value -eq '\') { return '\\' }
            return '\x{0:x2}' -f [byte][char]$match.Value
        })
        [Console]::Write("`e]633;E;$escapedCommand`a")
    }
    [Console]::Write("${escape}]633;D;$exitCode${bell}")
    [Console]::Write("${escape}]633;P;Cwd=$($executionContext.SessionState.Path.CurrentLocation)${bell}")
    return "PS $($executionContext.SessionState.Path.CurrentLocation)> "
}
"#
                .trim_start()
                .to_string()
}

#[cfg(test)]
mod tests {
    use super::{
        build_posix_integration_script, build_powershell_integration_script,
        build_zsh_integration_script, cleanup_shell_integration_dir_at,
        shell_integration_dir_for_terminal, shell_integration_parent_dir,
    };
    use std::fs;
    use std::time::{SystemTime, UNIX_EPOCH};

    #[test]
    fn powershell_integration_script_does_not_dot_source_profile() {
        let script = build_powershell_integration_script();

        assert!(
            !script.contains(". $PROFILE"),
            "PowerShell script must not dot-source $PROFILE; powershell.exe already loads profiles by default"
        );
    }

    #[test]
    fn powershell_integration_script_emits_completion_signal_in_prompt() {
        let script = build_powershell_integration_script();

        assert!(script.contains("function global:prompt"));
        assert!(script.contains("[Console]::Write(\"`e]633;D;$exitCode`a\")"));
        assert!(script.contains("633;P;Cwd="));
    }

    #[test]
    fn posix_and_zsh_integration_scripts_emit_escaped_command_lines_and_live_cwd() {
        let posix = build_posix_integration_script();
        assert!(posix.contains("char=\"${command_line:index:1}\""));
        assert!(posix.contains("633;E;%s"));
        assert!(posix.contains("\\x3b"));
        assert!(posix.contains("\\x20"));
        assert!(posix.contains("633;P;Cwd=%s"));

        let zsh = build_zsh_integration_script();
        assert!(zsh.contains("emulate -L zsh"));
        assert!(zsh.contains("__iris_command_output_start"));
        assert!(zsh.contains("preexec_functions+=(__iris_command_output_start)"));
        assert!(zsh.contains("633;C"));
        assert!(zsh.contains("633;E;%s"));
        assert!(zsh.contains("\\x3b"));
        assert!(zsh.contains("\\x20"));
        assert!(zsh.contains("633;P;Cwd=%s"));
    }

    #[test]
    fn cleanup_shell_integration_dir_removes_session_dir_and_empty_parent() {
        let unique = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("system clock before UNIX_EPOCH")
            .as_nanos();
        let test_root =
            std::env::temp_dir().join(format!("iris-terminal-integration-test-{}", unique));
        let terminal_id = "terminal-cleanup-1";

        let session_dir = shell_integration_dir_for_terminal(&test_root, terminal_id);
        fs::create_dir_all(&session_dir).expect("create session integration dir");
        fs::write(session_dir.join("hook.ps1"), "content").expect("write integration file");

        cleanup_shell_integration_dir_at(&test_root, terminal_id).expect("cleanup should succeed");

        assert!(
            !session_dir.exists(),
            "session integration directory should be removed"
        );
        assert!(
            !shell_integration_parent_dir(&test_root).exists(),
            "parent integration directory should be pruned when empty"
        );

        let _ = fs::remove_dir_all(&test_root);
    }

    #[test]
    fn cleanup_shell_integration_dir_keeps_parent_when_other_sessions_exist() {
        let unique = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("system clock before UNIX_EPOCH")
            .as_nanos();
        let test_root =
            std::env::temp_dir().join(format!("iris-terminal-integration-test-{}", unique));
        let terminal_a = "terminal-cleanup-a";
        let terminal_b = "terminal-cleanup-b";

        let dir_a = shell_integration_dir_for_terminal(&test_root, terminal_a);
        let dir_b = shell_integration_dir_for_terminal(&test_root, terminal_b);
        fs::create_dir_all(&dir_a).expect("create integration dir A");
        fs::create_dir_all(&dir_b).expect("create integration dir B");

        cleanup_shell_integration_dir_at(&test_root, terminal_a).expect("cleanup should succeed");

        assert!(!dir_a.exists(), "cleaned session dir should be removed");
        assert!(dir_b.exists(), "other session directory should remain");
        assert!(
            shell_integration_parent_dir(&test_root).exists(),
            "parent integration directory should remain while other sessions exist"
        );

        let _ = fs::remove_dir_all(&test_root);
    }
}

impl TerminalManager {
    /// Creates a new `TerminalManager` with no active sessions.
    pub fn new() -> Self {
        Self {
            sessions: Arc::new(Mutex::new(HashMap::new())),
        }
    }

    /// Creates a new terminal session with an interactive shell.
    ///
    /// # Arguments
    ///
    /// * `window` - The Tauri window to emit terminal output events to
    /// * `working_dir` - Optional working directory for the shell. If `None`,
    ///   the shell starts in its default directory.
    /// * `start_paused` - Buffer startup output and the exit event until listeners are ready.
    ///
    /// # Returns
    ///
    /// Returns `Ok(terminal_id)` with a UUID string identifying the session,
    /// or `Err` with an error message if creation fails.
    ///
    /// # Security
    ///
    /// The `working_dir` parameter is validated to prevent path traversal attacks:
    /// - Must be an absolute path
    /// - Must not contain null bytes
    /// - Must exist and be a directory
    /// - Symlinks are resolved via canonicalization
    ///
    /// # Events
    ///
    /// Terminal output is emitted to the window via events named
    /// `terminal-output-{terminal_id}`.
    pub fn create_session(
        &self,
        window: Window,
        working_dir: Option<String>,
        start_paused: bool,
    ) -> Result<String, String> {
        let pty_system = native_pty_system();
        let terminal_id = Uuid::new_v4().to_string();

        // Create PTY
        let pty_pair = pty_system
            .openpty(PtySize {
                rows: DEFAULT_PTY_ROWS,
                cols: DEFAULT_PTY_COLS,
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(|e| e.to_string())?;

        // Determine shell command and wire up hidden completion-signal hooks.
        let mut cmd = if cfg!(target_os = "windows") {
            let integration_dir = create_shell_integration_dir(&terminal_id)?;
            let integration_file = integration_dir.join("iris-terminal.ps1");
            write_shell_integration_file(
                &integration_file,
                &build_powershell_integration_script(),
            )?;

            let mut builder = CommandBuilder::new("powershell.exe");
            builder.arg("-NoLogo");
            builder.arg("-NoExit");
            builder.arg("-File");
            builder.arg(&integration_file);
            builder
        } else if cfg!(target_os = "macos") {
            let integration_dir = create_shell_integration_dir(&terminal_id)?;
            let zsh_dir = integration_dir.join("zsh");
            fs::create_dir_all(&zsh_dir)
                .map_err(|e| format!("Failed to create zsh integration dir: {}", e))?;
            let zsh_rc = zsh_dir.join(".zshrc");
            write_shell_integration_file(&zsh_rc, &build_zsh_integration_script())?;

            let mut builder = CommandBuilder::new("zsh");
            builder.env("ZDOTDIR", &zsh_dir);
            builder
        } else {
            let integration_dir = create_shell_integration_dir(&terminal_id)?;
            let bash_rc = integration_dir.join(".bashrc");
            write_shell_integration_file(&bash_rc, &build_posix_integration_script())?;

            let mut builder = CommandBuilder::new("bash");
            builder.arg("--rcfile");
            builder.arg(&bash_rc);
            builder.arg("-i");
            builder
        };

        // Ensure interactive tools (git pager/less/ncurses) get a fully capable terminal.
        // Without TERM, some commands show: "WARNING: terminal is not fully functional".
        if !cfg!(target_os = "windows") {
            cmd.env("TERM", "xterm-256color");
            cmd.env("COLORTERM", "truecolor");
            cmd.env("TERM_PROGRAM", "iris");
            // Make pager behavior predictable in embedded terminal.
            // -F: quit if one screen, -R: keep ANSI colors, -X: don't clear on exit
            // This reduces confusing pager states where space no longer inserts.
            cmd.env("PAGER", "less");
            cmd.env("LESS", "-FRX");
            // Disable git's pager in the embedded terminal to avoid mode switches
            // where Space scrolls pages instead of inserting a literal space.
            cmd.env("GIT_PAGER", "cat");
        }

        // Set working directory with validation
        if let Some(dir) = working_dir {
            // Check for null bytes which could truncate the path
            if dir.contains('\0') {
                return Err("Invalid working directory: contains null bytes".to_string());
            }

            // Validate path to prevent traversal attacks
            let path = Path::new(&dir);

            // Must be an absolute path
            if !path.is_absolute() {
                return Err("Invalid working directory: must be an absolute path".to_string());
            }

            // Verify directory exists before canonicalizing
            if !path.exists() {
                return Err(format!("Working directory does not exist: {}", dir));
            }

            if !path.is_dir() {
                return Err(format!("Working directory is not a directory: {}", dir));
            }

            // Canonicalize to resolve symlinks and relative components
            // This prevents symlink-based escapes
            let canonical_path = path
                .canonicalize()
                .map_err(|e| format!("Failed to resolve working directory path: {}", e))?;

            // Ensure the canonical path is still absolute (paranoia check)
            if !canonical_path.is_absolute() {
                return Err("Invalid working directory: resolved path is not absolute".to_string());
            }

            // On Windows, normalize away extended-length UNC prefixes (e.g. \\?\)
            // while still using the canonicalized path to prevent symlink-based escapes.
            #[cfg(target_os = "windows")]
            let final_path = {
                use std::path::PathBuf;
                let canonical_str = canonical_path.to_string_lossy();
                let normalized = if let Some(stripped) = canonical_str.strip_prefix(r"\\?\UNC\") {
                    // \\?\UNC\server\share\path -> \\server\share\path
                    format!(r"\\{}", stripped)
                } else if let Some(stripped) = canonical_str.strip_prefix(r"\\?\") {
                    // \\?\C:\path -> C:\path
                    stripped.to_string()
                } else {
                    canonical_str.to_string()
                };
                let final_path = PathBuf::from(normalized);

                // Security check: Verify path is still absolute after normalization
                if !final_path.is_absolute() {
                    return Err(format!(
                        "Path normalization resulted in non-absolute path: {:?}",
                        final_path
                    ));
                }
                final_path
            };
            #[cfg(not(target_os = "windows"))]
            let final_path = canonical_path;
            cmd.cwd(final_path);
        } else {
            // no working directory provided, shell will use its default
        }

        // Spawn child process
        let child = pty_pair
            .slave
            .spawn_command(cmd)
            .map_err(|e| e.to_string())?;
        let child: Arc<Mutex<Box<dyn portable_pty::Child + Send>>> = Arc::new(Mutex::new(child));
        let child_for_reader = Arc::clone(&child);

        // Clone for thread
        let terminal_id_clone = terminal_id.clone();
        let window_clone = window.clone();
        let mut reader = pty_pair
            .master
            .try_clone_reader()
            .map_err(|e| e.to_string())?;

        // Take writer once and store it before creating the session
        let writer = pty_pair.master.take_writer().map_err(|e| e.to_string())?;
        let writer = Arc::new(Mutex::new(writer));

        // Create stop flag for thread cleanup
        let stop_flag = Arc::new(AtomicBool::new(false));
        let stop_flag_clone = stop_flag.clone();

        // Create pause flag and output buffer for reconnection handling
        let paused = Arc::new(AtomicBool::new(start_paused));
        let paused_clone = paused.clone();
        let output_buffer: Arc<Mutex<VecDeque<String>>> = Arc::new(Mutex::new(VecDeque::new()));
        let output_buffer_clone = output_buffer.clone();
        let pending_exit: Arc<Mutex<Option<serde_json::Value>>> = Arc::new(Mutex::new(None));
        let pending_exit_clone = pending_exit.clone();

        // Spawn thread to read output.
        //
        // Note on thread termination: The read() call is blocking, so the stop_flag check
        // only happens between reads. In normal operation, close() drops the PTY writer
        // and kills the child process, both of which cause read() to return (EOF or error),
        // allowing the thread to exit. However, if a process stalls with no output:
        //
        // Worst-case cleanup delay: Indefinite if the child process doesn't produce output
        // and doesn't respond to termination signals. In practice:
        // - Most processes respond to SIGTERM/SIGKILL within 1-2 seconds
        // - PTY closure typically triggers EOF immediately
        // - Hung processes are rare edge cases
        //
        // Alternative considered: Non-blocking I/O with select/poll and timeouts would
        // enable predictable cleanup, but adds significant complexity for an edge case.
        // The current approach prioritizes simplicity while handling 99%+ of real scenarios.
        let reader_thread_handle = thread::spawn(move || {
            let mut buffer = [0u8; PTY_READ_BUFFER_SIZE];
            let mut overflow_logged = false; // Track if we've logged overflow warning
            loop {
                // SeqCst: Ensures all threads see the same order of stop_flag changes.
                // Critical for shutdown coordination between close() and reader thread.
                if stop_flag_clone.load(Ordering::SeqCst) {
                    break;
                }
                match reader.read(&mut buffer) {
                    Ok(n) => {
                        if n == 0 {
                            break;
                        }

                        let output = String::from_utf8_lossy(&buffer[..n]).to_string();

                        // Hold the buffer lock across the paused check and emission so
                        // resume cannot overtake a read or leave a chunk behind.
                        match output_buffer_clone.lock() {
                            Ok(mut buf) => {
                                if paused_clone.load(Ordering::Acquire) {
                                    // Buffer the output during reconnection
                                    // Prevent unbounded growth
                                    if buf.len() >= MAX_OUTPUT_BUFFER_SIZE {
                                        buf.pop_front();
                                        // Log overflow warning once to avoid spamming
                                        if !overflow_logged {
                                            println!(
                                                "[terminal] {} output buffer overflow - oldest output dropped. \
                                                Frontend may not have reconnected in time.",
                                                terminal_id_clone
                                            );
                                            overflow_logged = true;
                                        }
                                    }
                                    buf.push_back(output);
                                } else {
                                    // Keep emission ordered with the buffered output flush.
                                    overflow_logged = false;
                                    let _ = window_clone.emit(
                                        &format!("terminal-output-{}", terminal_id_clone),
                                        output,
                                    );
                                }
                            }
                            Err(error) => {
                                println!(
                                    "[terminal] {} output buffer lock poisoned: {}",
                                    terminal_id_clone, error
                                );
                                break;
                            }
                        }
                    }
                    Err(e) => {
                        println!(
                            "[terminal] {} reader thread exiting (read error: {})",
                            terminal_id_clone, e
                        );
                        break;
                    }
                }
            }
            if !stop_flag_clone.load(Ordering::SeqCst) {
                loop {
                    if stop_flag_clone.load(Ordering::SeqCst) {
                        break;
                    }
                    let status = match child_for_reader.lock() {
                        Ok(mut child) => match child.try_wait() {
                            Ok(status) => status,
                            Err(error) => {
                                println!(
                                    "[terminal] {} failed to get process exit status: {}",
                                    terminal_id_clone, error
                                );
                                break;
                            }
                        },
                        Err(error) => {
                            println!(
                                "[terminal] {} child process lock poisoned: {}",
                                terminal_id_clone, error
                            );
                            break;
                        }
                    };
                    if let Some(status) = status {
                        let payload = serde_json::json!({ "code": status.exit_code() });
                        match output_buffer_clone.lock() {
                            Ok(_buffer) => {
                                if paused_clone.load(Ordering::Acquire) {
                                    match pending_exit_clone.lock() {
                                        Ok(mut pending) => *pending = Some(payload),
                                        Err(error) => println!(
                                            "[terminal] {} pending exit lock poisoned: {}",
                                            terminal_id_clone, error
                                        ),
                                    }
                                } else if let Err(error) = window_clone
                                    .emit(&format!("terminal-exit-{}", terminal_id_clone), payload)
                                {
                                    println!(
                                        "[terminal] {} failed to emit process exit: {}",
                                        terminal_id_clone, error
                                    );
                                }
                            }
                            Err(error) => {
                                println!(
                                    "[terminal] {} output buffer lock poisoned before exit: {}",
                                    terminal_id_clone, error
                                );
                            }
                        }
                        break;
                    }
                    thread::sleep(Duration::from_millis(50));
                }
            }
        });

        // Store session
        let session = TerminalSession {
            pty_pair,
            child,
            writer: writer.clone(),
            stop_flag: stop_flag.clone(),
            paused,
            output_buffer,
            pending_exit,
            window: window.clone(),
            terminal_id_for_flush: terminal_id.clone(),
            reader_thread: Arc::new(Mutex::new(Some(reader_thread_handle))),
        };

        // Attempt to store session - if this fails, clean up resources to prevent leaks
        let mut sessions = self.sessions.lock().map_err(|e| {
            // Critical: Lock is poisoned. Clean up spawned resources before returning error.
            println!(
                "[terminal] Session lock poisoned during storage, cleaning up terminal {}",
                terminal_id
            );

            // Signal reader thread to stop
            stop_flag.store(true, Ordering::SeqCst);

            // Drop the session's writer Arc to close PTY write end
            // Clone the Arc to avoid partial move of session struct
            drop(session.writer.clone());

            // Kill child process to prevent orphaning
            if let Ok(mut child_guard) = session.child.lock() {
                let _ = child_guard.kill();
            }

            // Join reader thread to ensure clean shutdown
            // Extract and join the thread handle to prevent thread leak
            if let Ok(mut thread_handle_guard) = session.reader_thread.lock() {
                if let Some(handle) = thread_handle_guard.take() {
                    println!(
                        "[terminal] Joining reader thread for failed terminal {}",
                        terminal_id
                    );
                    let _ = handle.join(); // Best effort - may block if thread is hung
                }
            }

            e.to_string()
        })?;

        sessions.insert(terminal_id.clone(), session);

        Ok(terminal_id)
    }

    /// Writes data to a terminal session's stdin.
    ///
    /// # Arguments
    ///
    /// * `terminal_id` - The UUID of the terminal session
    /// * `data` - The string data to write (typically user keystrokes)
    ///
    /// # Returns
    ///
    /// Returns `Ok(())` on success, or `Err` if the terminal is not found
    /// or a write error occurs.
    pub fn write(&self, terminal_id: &str, data: &str) -> Result<(), String> {
        let sessions = self.sessions.lock().map_err(|e| e.to_string())?;
        if let Some(session) = sessions.get(terminal_id) {
            let mut writer = session.writer.lock().map_err(|e| e.to_string())?;
            writer
                .write_all(data.as_bytes())
                .map_err(|e| e.to_string())?;
            writer.flush().map_err(|e| e.to_string())?;
            Ok(())
        } else {
            Err("Terminal not found".to_string())
        }
    }

    /// Resizes a terminal session's PTY dimensions.
    ///
    /// This should be called when the frontend terminal display is resized
    /// to ensure proper text wrapping and cursor positioning.
    ///
    /// # Arguments
    ///
    /// * `terminal_id` - The UUID of the terminal session
    /// * `rows` - The new number of rows (height)
    /// * `cols` - The new number of columns (width)
    ///
    /// # Returns
    ///
    /// Returns `Ok(())` on success, or `Err` if the terminal is not found
    /// or the resize operation fails.
    pub fn resize(&self, terminal_id: &str, rows: u16, cols: u16) -> Result<(), String> {
        let sessions = self.sessions.lock().map_err(|e| e.to_string())?;
        if let Some(session) = sessions.get(terminal_id) {
            session
                .pty_pair
                .master
                .resize(PtySize {
                    rows,
                    cols,
                    pixel_width: 0,
                    pixel_height: 0,
                })
                .map_err(|e| e.to_string())?;
            Ok(())
        } else {
            Err("Terminal not found".to_string())
        }
    }

    /// Closes a terminal session and cleans up all associated resources.
    ///
    /// This method performs a complete cleanup:
    /// 1. Signals the reader thread to stop
    /// 2. Closes the PTY writer (sends EOF to child)
    /// 3. Kills the child process if still running
    /// 4. Waits for process exit to prevent zombies
    /// 5. Closes all file descriptors
    ///
    /// # Arguments
    ///
    /// * `terminal_id` - The UUID of the terminal session to close
    ///
    /// # Returns
    ///
    /// Returns `Ok(())` even if the terminal was not found (idempotent).
    /// Returns `Err` only if the session lock is poisoned. Process reaping
    /// and reader-thread shutdown normally continue on a detached cleanup
    /// thread. If that thread cannot be spawned, cleanup runs synchronously
    /// and may block the Tauri command worker.
    pub fn close(&self, terminal_id: &str) -> Result<(), String> {
        // Remove the session atomically, then release the global registry lock
        // before any potentially blocking process or thread cleanup. Other
        // terminals must remain writable/resizable while this one shuts down.
        let session = {
            let mut sessions = self.sessions.lock().map_err(|e| e.to_string())?;
            sessions.remove(terminal_id)
        };

        if let Some(session) = session {
            let cleanup_payload = Arc::new(Mutex::new(Some((session, terminal_id.to_string()))));
            let worker_payload = Arc::clone(&cleanup_payload);

            let spawn_result = thread::Builder::new()
                .name(format!("terminal-cleanup-{}", terminal_id))
                .spawn(move || {
                    let payload = match worker_payload.lock() {
                        Ok(mut payload) => payload.take(),
                        Err(poisoned) => poisoned.into_inner().take(),
                    };
                    if let Some((session, terminal_id)) = payload {
                        cleanup_terminal_session(session, terminal_id);
                    }
                });

            if let Err(e) = spawn_result {
                println!(
                    "[terminal] {} failed to start cleanup thread: {}; \
                     cleaning up synchronously",
                    terminal_id, e
                );
                let payload = match cleanup_payload.lock() {
                    Ok(mut payload) => payload.take(),
                    Err(poisoned) => poisoned.into_inner().take(),
                };
                if let Some((session, terminal_id)) = payload {
                    cleanup_terminal_session(session, terminal_id);
                }
            }
        }
        Ok(())
    }

    /// Pauses output emission for a terminal session during frontend reconnection.
    ///
    /// When paused, terminal output is buffered instead of emitted as events.
    /// This prevents output loss during the window between frontend listener
    /// disposal and new listener attachment.
    ///
    /// # Arguments
    ///
    /// * `terminal_id` - The UUID of the terminal session to pause
    ///
    /// # Returns
    ///
    /// Returns `Ok(())` on success, or `Err` if the terminal is not found.
    pub fn pause_output(&self, terminal_id: &str) -> Result<(), String> {
        let sessions = self.sessions.lock().map_err(|e| e.to_string())?;
        if let Some(session) = sessions.get(terminal_id) {
            let _buffer = session.output_buffer.lock().map_err(|e| e.to_string())?;
            // Release ordering: Ensures any pending writes complete before reader
            // thread sees the paused flag. Pairs with Acquire in reader thread.
            session.paused.store(true, Ordering::Release);
            Ok(())
        } else {
            Err("Terminal not found".to_string())
        }
    }

    /// Resumes output emission and flushes any buffered output.
    ///
    /// This should be called after the frontend has attached a new event listener.
    /// All buffered output is emitted in order, then normal emission resumes.
    ///
    /// # Arguments
    ///
    /// * `terminal_id` - The UUID of the terminal session to resume
    ///
    /// # Returns
    ///
    /// Returns `Ok(buffered_count)` with the number of buffered chunks flushed,
    /// or `Err` if the terminal is not found.
    pub fn resume_output(&self, terminal_id: &str) -> Result<usize, String> {
        let sessions = self.sessions.lock().map_err(|e| e.to_string())?;
        if let Some(session) = sessions.get(terminal_id) {
            // Flush buffered output with buffer lock held
            let mut buffer = session.output_buffer.lock().map_err(|e| e.to_string())?;
            let buffered_count = buffer.len();

            // Emit all buffered output
            for output in buffer.drain(..) {
                if let Err(e) = session.window.emit(
                    &format!("terminal-output-{}", session.terminal_id_for_flush),
                    output,
                ) {
                    // Log warning but continue - emit failure during reconnection is acceptable
                    // (window closed, listener not attached, etc). Terminal output is ephemeral.
                    println!(
                        "[terminal] {} failed to emit buffered output during resume: {}",
                        terminal_id, e
                    );
                }
            }
            let mut pending = session.pending_exit.lock().map_err(|e| e.to_string())?;
            if let Some(payload) = pending.as_ref() {
                session
                    .window
                    .emit(
                        &format!("terminal-exit-{}", session.terminal_id_for_flush),
                        payload.clone(),
                    )
                    .map_err(|e| format!("Failed to emit terminal exit: {}", e))?;
                pending.take();
            }

            // Resume normal emission BEFORE releasing buffer lock
            // This prevents race condition where reader thread could add to buffer
            // between drain() and paused flag update, causing lost output
            // Release ordering: Ensures buffer flush completes before reader thread
            // sees paused=false. Pairs with Acquire in reader thread.
            session.paused.store(false, Ordering::Release);

            // Buffer lock is automatically released here when 'buffer' goes out of scope
            drop(buffer);

            Ok(buffered_count)
        } else {
            Err("Terminal not found".to_string())
        }
    }
}

// Tauri commands

/// Creates a new terminal session.
///
/// This is a Tauri command that wraps [`TerminalManager::create_session`].
///
/// # Arguments
///
/// * `window` - Injected by Tauri, the calling window
/// * `state` - Injected by Tauri, the shared TerminalManager
/// * `working_dir` - Optional working directory path
/// * `start_paused` - Buffer output and exit until `resume_terminal_output` is called
#[tauri::command]
pub async fn create_terminal(
    window: Window,
    state: tauri::State<'_, Arc<TerminalManager>>,
    working_dir: Option<String>,
    start_paused: Option<bool>,
) -> Result<String, String> {
    state.create_session(window, working_dir, start_paused.unwrap_or(false))
}

/// Writes input data to a terminal session.
///
/// This is a Tauri command that wraps [`TerminalManager::write`].
#[tauri::command]
pub async fn write_to_terminal(
    state: tauri::State<'_, Arc<TerminalManager>>,
    terminal_id: String,
    data: String,
) -> Result<(), String> {
    state.write(&terminal_id, &data)
}

/// Resizes a terminal session's dimensions.
///
/// This is a Tauri command that wraps [`TerminalManager::resize`].
#[tauri::command]
pub async fn resize_terminal(
    state: tauri::State<'_, Arc<TerminalManager>>,
    terminal_id: String,
    rows: u16,
    cols: u16,
) -> Result<(), String> {
    state.resize(&terminal_id, rows, cols)
}

/// Closes a terminal session and releases all resources.
///
/// This is a Tauri command that wraps [`TerminalManager::close`].
#[tauri::command]
pub async fn close_terminal(
    state: tauri::State<'_, Arc<TerminalManager>>,
    terminal_id: String,
) -> Result<(), String> {
    state.close(&terminal_id)
}

/// Pauses terminal output emission during frontend reconnection.
///
/// This is a Tauri command that wraps [`TerminalManager::pause_output`].
/// Call this before disposing the frontend terminal to buffer output.
#[tauri::command]
pub async fn pause_terminal_output(
    state: tauri::State<'_, Arc<TerminalManager>>,
    terminal_id: String,
) -> Result<(), String> {
    state.pause_output(&terminal_id)
}

/// Resumes terminal output emission and flushes buffered output.
///
/// This is a Tauri command that wraps [`TerminalManager::resume_output`].
/// Call this after attaching the new frontend event listener.
#[tauri::command]
pub async fn resume_terminal_output(
    state: tauri::State<'_, Arc<TerminalManager>>,
    terminal_id: String,
) -> Result<usize, String> {
    state.resume_output(&terminal_id)
}
