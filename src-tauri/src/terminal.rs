use portable_pty::{native_pty_system, CommandBuilder, PtyPair, PtySize};
use std::collections::HashMap;
use std::io::{Read, Write};
use std::path::Path;
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc, Mutex,
};
use std::thread;
use tauri::Window;
use uuid::Uuid;

pub struct TerminalSession {
    pty_pair: PtyPair,
    _child: Box<dyn portable_pty::Child + Send>,
    writer: Arc<Mutex<Box<dyn Write + Send>>>,
    stop_flag: Arc<AtomicBool>,
}

pub struct TerminalManager {
    sessions: Arc<Mutex<HashMap<String, TerminalSession>>>,
}

impl TerminalManager {
    pub fn new() -> Self {
        Self {
            sessions: Arc::new(Mutex::new(HashMap::new())),
        }
    }

    pub fn create_session(
        &self,
        window: Window,
        working_dir: Option<String>,
    ) -> Result<String, String> {
        let pty_system = native_pty_system();

        // Create PTY
        let pty_pair = pty_system
            .openpty(PtySize {
                rows: 24,
                cols: 80,
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(|e| e.to_string())?;

        // Determine shell command
        let mut cmd = if cfg!(target_os = "windows") {
            CommandBuilder::new("powershell.exe")
        } else if cfg!(target_os = "macos") {
            CommandBuilder::new("zsh")
        } else {
            CommandBuilder::new("bash")
        };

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

            println!(
                "🔧 Setting terminal working directory to: {:?}",
                canonical_path
            );
            cmd.cwd(canonical_path);
        } else {
            println!("⚠️ No working directory provided, using default");
        }

        // Spawn child process
        let child = pty_pair
            .slave
            .spawn_command(cmd)
            .map_err(|e| e.to_string())?;

        let terminal_id = Uuid::new_v4().to_string();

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

        // Spawn thread to read output
        thread::spawn(move || {
            let mut buffer = [0u8; 8192];
            loop {
                if stop_flag_clone.load(Ordering::Relaxed) {
                    break;
                }
                match reader.read(&mut buffer) {
                    Ok(n) if n > 0 => {
                        let output = String::from_utf8_lossy(&buffer[..n]).to_string();
                        let _ = window_clone
                            .emit(&format!("terminal-output-{}", terminal_id_clone), output);
                    }
                    _ => break,
                }
            }
        });

        // Store session
        let session = TerminalSession {
            pty_pair,
            _child: child,
            writer,
            stop_flag,
        };
        self.sessions
            .lock()
            .map_err(|e| e.to_string())?
            .insert(terminal_id.clone(), session);

        Ok(terminal_id)
    }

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

    pub fn resize(&self, terminal_id: &str, rows: u16, cols: u16) -> Result<(), String> {
        let sessions = self.sessions.lock().unwrap();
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

    pub fn close(&self, terminal_id: &str) -> Result<(), String> {
        let mut sessions = self.sessions.lock().unwrap();
        if let Some(session) = sessions.remove(terminal_id) {
            // Signal thread to stop
            session.stop_flag.store(true, Ordering::Relaxed);
        }
        Ok(())
    }
}

// Tauri commands
#[tauri::command]
pub async fn create_terminal(
    window: Window,
    state: tauri::State<'_, Arc<Mutex<TerminalManager>>>,
    working_dir: Option<String>,
) -> Result<String, String> {
    let manager = state.lock().unwrap();
    manager.create_session(window, working_dir)
}

#[tauri::command]
pub async fn write_to_terminal(
    state: tauri::State<'_, Arc<Mutex<TerminalManager>>>,
    terminal_id: String,
    data: String,
) -> Result<(), String> {
    let manager = state.lock().unwrap();
    manager.write(&terminal_id, &data)
}

#[tauri::command]
pub async fn resize_terminal(
    state: tauri::State<'_, Arc<Mutex<TerminalManager>>>,
    terminal_id: String,
    rows: u16,
    cols: u16,
) -> Result<(), String> {
    let manager = state.lock().unwrap();
    manager.resize(&terminal_id, rows, cols)
}

#[tauri::command]
pub async fn close_terminal(
    state: tauri::State<'_, Arc<Mutex<TerminalManager>>>,
    terminal_id: String,
) -> Result<(), String> {
    let manager = state.lock().unwrap();
    manager.close(&terminal_id)
}
