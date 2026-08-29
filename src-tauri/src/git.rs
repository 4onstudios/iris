use git2::{build::CheckoutBuilder, BlameOptions, DiffOptions, Patch, Repository, Status, StatusOptions};
use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitStatusFile {
    pub path: String,
    pub status: String,
    pub is_new: bool,
    pub is_modified: bool,
    pub is_deleted: bool,
    pub is_renamed: bool,
    pub is_staged: bool,
    pub is_unstaged: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitStatusResponse {
    pub repo_root: String,
    pub files: Vec<GitStatusFile>,
}

#[derive(Serialize)]
pub struct GitDiffLine {
    #[serde(rename = "type")]
    pub line_type: String,
    pub content: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitDiffHunk {
    pub id: String,
    pub session_version: u32,
    pub header: String,
    pub old_start: u32,
    pub old_lines: u32,
    pub new_start: u32,
    pub new_lines: u32,
    pub lines_added: u32,
    pub lines_removed: u32,
    pub preview: String,
    pub lines: Vec<GitDiffLine>,
    pub original_range_start: u32,
    pub original_range_lines: u32,
    pub modified_range_start: u32,
    pub modified_range_lines: u32,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitDiffResponse {
    pub hunks: Vec<GitDiffHunk>,
    pub tracked: bool,
    pub repo_root: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitBlameLine {
    pub line: u32,
    pub commit: String,
    pub author: String,
    pub author_email: Option<String>,
    pub timestamp: i64,
    pub summary: String,
    pub is_uncommitted: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitBlameResponse {
    pub lines: Vec<GitBlameLine>,
    pub tracked: bool,
    pub repo_root: String,
}

fn normalize_path(path: &Path) -> String {
    path.to_string_lossy().replace('\\', "/")
}

fn status_label(status: Status) -> String {
    if status.is_index_new() || status.is_wt_new() {
        return "new".to_string();
    }

    if status.is_conflicted() {
        return "conflicted".to_string();
    }

    if status.is_index_deleted() || status.is_wt_deleted() {
        return "deleted".to_string();
    }

    if status.is_index_renamed() || status.is_wt_renamed() {
        return "renamed".to_string();
    }

    if status.is_index_modified()
        || status.is_wt_modified()
        || status.is_index_typechange()
        || status.is_wt_typechange()
    {
        return "modified".to_string();
    }

    "changed".to_string()
}

fn open_repo(workspace_path: &str) -> Result<(Repository, PathBuf), String> {
    let absolute_workspace = PathBuf::from(workspace_path);
    let repo = Repository::discover(&absolute_workspace)
        .map_err(|err| format!("Unable to discover git repository: {}", err))?;

    let repo_root_path = repo
        .workdir()
        .map(Path::to_path_buf)
        .ok_or_else(|| "Repository has no working directory".to_string())?;

    Ok((repo, repo_root_path))
}

fn resolve_relative_path(repo_root: &Path, file_path: &str) -> Result<PathBuf, String> {
    let candidate = PathBuf::from(file_path);

    if candidate.is_absolute() {
        let relative = candidate
            .strip_prefix(repo_root)
            .map_err(|_| "File path is outside repository root".to_string())?;
        return Ok(relative.to_path_buf());
    }

    Ok(candidate)
}

fn count_text_lines(content: &str) -> usize {
    if content.is_empty() {
        return 0;
    }

    content.split('\n').count()
}

fn split_lines_for_payload(content: &str) -> Vec<String> {
    if content.is_empty() {
        return vec![String::new()];
    }

    content
        .split('\n')
        .map(|line| line.trim_end_matches('\r').to_string())
        .collect()
}

fn build_preview(content: &str, fallback: &str) -> String {
    let trimmed = content.trim();
    if trimmed.is_empty() {
        return fallback.to_string();
    }

    trimmed.to_string()
}

fn extract_hunk_header_text(raw_header: &str) -> String {
    let trimmed = raw_header.trim();
    if let Some(first_at) = trimmed.find("@@") {
        let rest = &trimmed[first_at + 2..];
        if let Some(second_at) = rest.find("@@") {
            return rest[second_at + 2..].trim().to_string();
        }
    }

    String::new()
}

fn build_untracked_file_hunk(
    absolute_path: &Path,
    relative_path: &Path,
) -> Result<Vec<GitDiffHunk>, String> {
    let file_content = std::fs::read_to_string(absolute_path)
        .map_err(|err| format!("Unable to read untracked file: {}", err))?;

    let line_count = count_text_lines(&file_content) as u32;
    let lines = split_lines_for_payload(&file_content)
        .into_iter()
        .map(|content| GitDiffLine {
            line_type: "added".to_string(),
            content,
        })
        .collect();

    Ok(vec![GitDiffHunk {
        id: format!("{}:0:0:1", normalize_path(relative_path)),
        session_version: 1,
        header: "Untracked file".to_string(),
        old_start: 0,
        old_lines: 0,
        new_start: 1,
        new_lines: line_count,
        lines_added: line_count,
        lines_removed: 0,
        preview: "New file".to_string(),
        lines,
        original_range_start: 0,
        original_range_lines: 0,
        modified_range_start: 1,
        modified_range_lines: line_count,
    }])
}

#[tauri::command]
pub fn get_git_status(workspace_path: String) -> Result<GitStatusResponse, String> {
    let (repo, repo_root_path) = open_repo(&workspace_path)?;

    let mut options = StatusOptions::new();
    options
        .include_untracked(true)
        .include_ignored(false)
        .renames_head_to_index(true)
        .renames_index_to_workdir(true)
        .recurse_untracked_dirs(true)
        .include_unmodified(false);

    let statuses = repo
        .statuses(Some(&mut options))
        .map_err(|err| format!("Unable to read git status: {}", err))?;

    let mut files: Vec<GitStatusFile> = Vec::new();

    for entry in statuses.iter() {
        let status = entry.status();
        let relative_path = match entry.path() {
            Ok(path) if !path.is_empty() => PathBuf::from(path),
            _ => continue,
        };

        let absolute_file_path = repo_root_path.join(&relative_path);
        files.push(GitStatusFile {
            path: normalize_path(&absolute_file_path),
            status: status_label(status),
            is_new: status.is_index_new() || status.is_wt_new(),
            is_modified: status.is_index_modified()
                || status.is_wt_modified()
                || status.is_index_typechange()
                || status.is_wt_typechange(),
            is_deleted: status.is_index_deleted() || status.is_wt_deleted(),
            is_renamed: status.is_index_renamed() || status.is_wt_renamed(),
            is_staged: status.is_index_new()
                || status.is_index_modified()
                || status.is_index_deleted()
                || status.is_index_renamed()
                || status.is_index_typechange(),
            is_unstaged: status.is_wt_new()
                || status.is_wt_modified()
                || status.is_wt_deleted()
                || status.is_wt_renamed()
                || status.is_wt_typechange()
                || status.is_conflicted(),
        });
    }

    files.sort_by(|a, b| a.path.cmp(&b.path));

    Ok(GitStatusResponse {
        repo_root: normalize_path(&repo_root_path),
        files,
    })
}

#[tauri::command]
pub fn stage_git_file(workspace_path: String, file_path: String) -> Result<(), String> {
    let (repo, repo_root_path) = open_repo(&workspace_path)?;
    let relative_path = resolve_relative_path(&repo_root_path, &file_path)?;

    let mut index = repo
        .index()
        .map_err(|err| format!("Unable to open git index: {}", err))?;

    index
        .add_path(&relative_path)
        .map_err(|err| format!("Unable to stage file: {}", err))?;

    index
        .write()
        .map_err(|err| format!("Unable to write git index: {}", err))?;

    Ok(())
}

#[tauri::command]
pub fn unstage_git_file(workspace_path: String, file_path: String) -> Result<(), String> {
    let (repo, repo_root_path) = open_repo(&workspace_path)?;
    let relative_path = resolve_relative_path(&repo_root_path, &file_path)?;

    let head = repo
        .revparse_single("HEAD")
        .map_err(|err| format!("Unable to resolve HEAD: {}", err))?;

    repo.reset_default(Some(&head), std::iter::once(relative_path.as_path()))
        .map_err(|err| format!("Unable to unstage file: {}", err))?;

    Ok(())
}

#[tauri::command]
pub fn discard_git_file(workspace_path: String, file_path: String) -> Result<(), String> {
    let (repo, repo_root_path) = open_repo(&workspace_path)?;
    let relative_path = resolve_relative_path(&repo_root_path, &file_path)?;
    let absolute_path = repo_root_path.join(&relative_path);

    let mut options = StatusOptions::new();
    options
        .include_untracked(true)
        .include_ignored(false)
        .recurse_untracked_dirs(true)
        .include_unmodified(false)
        .pathspec(relative_path.as_path());

    let statuses = repo
        .statuses(Some(&mut options))
        .map_err(|err| format!("Unable to inspect file status: {}", err))?;

    let status = statuses.iter().next().map(|entry| entry.status());

    if matches!(status, Some(s) if s.is_wt_new()) {
        if absolute_path.exists() {
            fs::remove_file(&absolute_path)
                .map_err(|err| format!("Unable to remove untracked file: {}", err))?;
        }
        return Ok(());
    }

    let mut checkout_builder = CheckoutBuilder::new();
    checkout_builder.force();
    checkout_builder.path(relative_path.as_path());

    repo.checkout_head(Some(&mut checkout_builder))
        .map_err(|err| format!("Unable to discard file changes: {}", err))?;

    Ok(())
}

#[tauri::command]
pub fn get_git_file_diff(file_path: String) -> Result<GitDiffResponse, String> {
    if file_path.trim().is_empty() {
        return Err("Missing file path".to_string());
    }

    let absolute_path = PathBuf::from(&file_path);
    let workspace_path = absolute_path
        .parent()
        .ok_or_else(|| "Unable to resolve file parent directory".to_string())?;

    let (repo, repo_root_path) = open_repo(
        workspace_path
            .to_str()
            .ok_or_else(|| "Invalid file path".to_string())?,
    )?;

    let relative_path = resolve_relative_path(&repo_root_path, &file_path)?;
    let absolute_file_path = repo_root_path.join(&relative_path);

    let mut status_options = StatusOptions::new();
    status_options
        .include_untracked(true)
        .include_ignored(false)
        .recurse_untracked_dirs(true)
        .include_unmodified(false)
        .pathspec(relative_path.as_path());

    let statuses = repo
        .statuses(Some(&mut status_options))
        .map_err(|err| format!("Unable to inspect file status: {}", err))?;

    let status = statuses.iter().next().map(|entry| entry.status());
    if matches!(status, Some(s) if s.is_wt_new()) {
        let hunks = build_untracked_file_hunk(&absolute_file_path, &relative_path)?;
        return Ok(GitDiffResponse {
            hunks,
            tracked: false,
            repo_root: normalize_path(&repo_root_path),
        });
    }

    let head_tree = repo.head().ok().and_then(|head| head.peel_to_tree().ok());
    let mut diff_options = DiffOptions::new();
    diff_options
        .pathspec(relative_path.as_path())
        .context_lines(0)
        .include_untracked(true)
        .include_typechange(true)
        .recurse_untracked_dirs(true);

    let diff = repo
        .diff_tree_to_workdir_with_index(head_tree.as_ref(), Some(&mut diff_options))
        .map_err(|err| format!("Unable to compute git diff: {}", err))?;

    let relative_path_str = normalize_path(&relative_path);
    let mut hunks: Vec<GitDiffHunk> = Vec::new();

    for (delta_index, _) in diff.deltas().enumerate() {
        let patch = match Patch::from_diff(&diff, delta_index)
            .map_err(|err| format!("Unable to read git patch: {}", err))?
        {
            Some(value) => value,
            None => continue,
        };

        let hunk_count = patch.num_hunks();
        for hunk_index in 0..hunk_count {
            let (hunk, line_count) = patch
                .hunk(hunk_index)
                .map_err(|err| format!("Unable to read git hunk: {}", err))?;

            let old_start = hunk.old_start() as u32;
            let old_lines = hunk.old_lines() as u32;
            let new_start = hunk.new_start() as u32;
            let new_lines = hunk.new_lines() as u32;

            let mut lines_added: u32 = 0;
            let mut lines_removed: u32 = 0;
            let mut preview = String::new();
            let mut lines: Vec<GitDiffLine> = Vec::new();

            for line_index in 0..line_count {
                let line = patch
                    .line_in_hunk(hunk_index, line_index)
                    .map_err(|err| format!("Unable to read git hunk line: {}", err))?;

                let content = String::from_utf8_lossy(line.content())
                    .trim_end_matches('\n')
                    .trim_end_matches('\r')
                    .to_string();

                match line.origin() {
                    '+' => {
                        lines.push(GitDiffLine {
                            line_type: "added".to_string(),
                            content: content.clone(),
                        });
                        lines_added += 1;
                        if preview.is_empty() {
                            preview = build_preview(
                                &content,
                                &format!(
                                    "Added near line {}",
                                    if new_start > 0 { new_start } else { 1 }
                                ),
                            );
                        }
                    }
                    '-' => {
                        lines.push(GitDiffLine {
                            line_type: "removed".to_string(),
                            content: content.clone(),
                        });
                        lines_removed += 1;
                        if preview.is_empty() {
                            preview = build_preview(
                                &content,
                                &format!(
                                    "Removed near line {}",
                                    if old_start > 0 { old_start } else { 1 }
                                ),
                            );
                        }
                    }
                    ' ' => {
                        lines.push(GitDiffLine {
                            line_type: "context".to_string(),
                            content,
                        });
                    }
                    _ => {
                        lines.push(GitDiffLine {
                            line_type: "meta".to_string(),
                            content,
                        });
                    }
                }
            }

            let header = extract_hunk_header_text(&String::from_utf8_lossy(hunk.header()));

            hunks.push(GitDiffHunk {
                id: format!(
                    "{}:{}:{}:{}",
                    relative_path_str, hunk_index, old_start, new_start
                ),
                session_version: 1,
                header,
                old_start,
                old_lines,
                new_start,
                new_lines,
                lines_added,
                lines_removed,
                preview: if preview.is_empty() {
                    format!(
                        "Change near line {}",
                        if new_start > 0 {
                            new_start
                        } else if old_start > 0 {
                            old_start
                        } else {
                            1
                        }
                    )
                } else {
                    preview
                },
                lines,
                original_range_start: old_start,
                original_range_lines: old_lines,
                modified_range_start: std::cmp::max(
                    1,
                    if new_start > 0 { new_start } else { old_start },
                ),
                modified_range_lines: new_lines,
            });
        }
    }

    Ok(GitDiffResponse {
        hunks,
        tracked: true,
        repo_root: normalize_path(&repo_root_path),
    })
}

#[tauri::command]
pub fn get_git_show_commit(file_path: String, commit: String) -> Result<String, String> {
    if commit.trim().is_empty() {
        return Err("Missing commit id".to_string());
    }

    // Git commit SHAs are 7-40 hex characters. Reject anything else
    // (including strings starting with "-") so `commit` can never be
    // interpreted as a git CLI option when passed through to `git show`.
    let is_valid_sha = commit.len() >= 7
        && commit.len() <= 40
        && commit.chars().all(|c| c.is_ascii_hexdigit());
    if !is_valid_sha {
        return Err("Invalid commit id".to_string());
    }

    let absolute_path = PathBuf::from(&file_path);
    let workspace_path = absolute_path
        .parent()
        .ok_or_else(|| "Unable to resolve file parent directory".to_string())?;

    let (_repo, repo_root_path) = open_repo(
        workspace_path
            .to_str()
            .ok_or_else(|| "Invalid file path".to_string())?,
    )?;

    let output = std::process::Command::new("git")
        .arg("-C")
        .arg(&repo_root_path)
        .arg("show")
        .arg("--no-color")
        .arg(&commit)
        .output()
        .map_err(|err| format!("Unable to run git show: {}", err))?;

    if !output.status.success() {
        return Err(String::from_utf8_lossy(&output.stderr).to_string());
    }

    Ok(String::from_utf8_lossy(&output.stdout).to_string())
}

#[tauri::command]
pub fn get_git_file_blame(file_path: String, line: Option<u32>) -> Result<GitBlameResponse, String> {
    if file_path.trim().is_empty() {
        return Err("Missing file path".to_string());
    }
    if matches!(line, Some(0)) {
        return Err("Invalid line number".to_string());
    }

    let absolute_path = PathBuf::from(&file_path);
    let workspace_path = absolute_path
        .parent()
        .ok_or_else(|| "Unable to resolve file parent directory".to_string())?;

    let (repo, repo_root_path) = open_repo(
        workspace_path
            .to_str()
            .ok_or_else(|| "Invalid file path".to_string())?,
    )?;

    let relative_path = resolve_relative_path(&repo_root_path, &file_path)?;

    // A file with no commits yet (e.g. newly added/untracked) has nothing to blame.
    if repo.head().is_err() {
        return Ok(GitBlameResponse {
            lines: Vec::new(),
            tracked: false,
            repo_root: normalize_path(&repo_root_path),
        });
    }

    let mut blame_options = BlameOptions::new();
    blame_options.track_copies_same_commit_moves(true);
    if let Some(line) = line {
        blame_options.min_line(line as usize).max_line(line as usize);
    }

    let blame = match repo.blame_file(&relative_path, Some(&mut blame_options)) {
        Ok(blame) => blame,
        Err(_) => {
            return Ok(GitBlameResponse {
                lines: Vec::new(),
                tracked: false,
                repo_root: normalize_path(&repo_root_path),
            });
        }
    };

    let mut lines: Vec<GitBlameLine> = Vec::new();

    for hunk in blame.iter() {
        let commit_id = hunk.final_commit_id();
        let is_uncommitted = commit_id.is_zero();

        let (author, author_email, timestamp, summary) = if is_uncommitted {
            (
                "You".to_string(),
                None,
                0,
                "Uncommitted changes".to_string(),
            )
        } else {
            let signature = hunk.final_signature();
            let name = signature
                .as_ref()
                .and_then(|sig| sig.name().ok())
                .unwrap_or("Unknown")
                .to_string();
            let email = signature.as_ref().and_then(|sig| sig.email().ok()).map(str::to_string);
            let when = signature.as_ref().map(|sig| sig.when().seconds()).unwrap_or(0);

            let commit_summary = repo
                .find_commit(commit_id)
                .ok()
                .and_then(|commit| commit.summary().ok().flatten().map(str::to_string))
                .unwrap_or_default();

            (name, email, when, commit_summary)
        };

        let start_line = hunk.final_start_line() as u32;
        let line_count = hunk.lines_in_hunk() as u32;

        for offset in 0..line_count {
            lines.push(GitBlameLine {
                line: start_line + offset,
                commit: commit_id.to_string(),
                author: author.clone(),
                author_email: author_email.clone(),
                timestamp,
                summary: summary.clone(),
                is_uncommitted,
            });
        }
    }

    lines.sort_by_key(|entry| entry.line);

    Ok(GitBlameResponse {
        lines,
        tracked: true,
        repo_root: normalize_path(&repo_root_path),
    })
}
