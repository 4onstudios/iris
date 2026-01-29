use regex::Regex;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::Path;
use walkdir::WalkDir;

// Maximum file size to read (10MB) - prevents memory exhaustion attacks
const MAX_FILE_SIZE: u64 = 10 * 1024 * 1024;

#[derive(Debug, Serialize, Deserialize)]
pub struct SearchMatch {
    #[serde(rename = "lineNumber")]
    pub line_number: usize,
    pub line: String,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct FileSearchResult {
    #[serde(rename = "relativePath")]
    pub relative_path: String,
    pub matches: Vec<SearchMatch>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct SearchResponse {
    pub results: Vec<FileSearchResult>,
}

#[tauri::command]
pub fn search_files(
    search_text: String,
    cwd: String,
    case_sensitive: bool,
    regex: bool,
    whole_word: bool,
) -> Result<SearchResponse, String> {
    let mut results = Vec::new();
    let cwd_path = Path::new(&cwd);
    let search_lower = search_text.to_lowercase();

    // Validate regex patterns upfront (consistent with JavaScript validation)
    if regex {
        let pattern = if case_sensitive {
            search_text.clone()
        } else {
            format!("(?i){}", search_text)
        };
        Regex::new(&pattern).map_err(|e| format!("Invalid regex pattern: {}", e))?;
    }

    // Validate whole-word regex pattern
    if whole_word && !regex {
        let pattern = if case_sensitive {
            format!(r"\b{}\b", regex::escape(&search_text))
        } else {
            format!(r"(?i)\b{}\b", regex::escape(&search_text))
        };
        Regex::new(&pattern).map_err(|e| format!("Invalid regex pattern: {}", e))?;
    }

    for entry in WalkDir::new(&cwd)
        .follow_links(false)
        .into_iter()
        .filter_entry(|e| {
            let name = e.file_name().to_string_lossy();
            // Skip hidden entries (starting with .)
            if name.starts_with('.') {
                return false;
            }
            // Only apply directory exclusions to directories, not files
            if e.file_type().is_dir() {
                return name != "node_modules"
                    && name != "dist"
                    && name != "build"
                    && name != "out";
            }
            // Allow all non-hidden files to pass through
            true
        })
        .filter_map(|e| e.ok())
    {
        if !entry.file_type().is_file() {
            continue;
        }

        let path = entry.path();

        // Check file size before reading to prevent memory exhaustion
        if let Ok(metadata) = fs::metadata(path) {
            if metadata.len() > MAX_FILE_SIZE {
                continue; // Skip files larger than 10MB
            }
        }

        if let Ok(content) = fs::read_to_string(path) {
            let mut matches = Vec::new();

            // Pre-compile regex patterns once per file for better performance
            // (Already validated, so unwrap is safe)
            let regex_pattern = if regex {
                let pattern = if case_sensitive {
                    search_text.clone()
                } else {
                    format!("(?i){}", search_text)
                };
                Some(Regex::new(&pattern).unwrap())
            } else {
                None
            };

            let whole_word_pattern = if whole_word && !regex {
                let pattern = if case_sensitive {
                    format!(r"\b{}\b", regex::escape(&search_text))
                } else {
                    format!(r"(?i)\b{}\b", regex::escape(&search_text))
                };
                Some(Regex::new(&pattern).unwrap())
            } else {
                None
            };

            for (line_num, line) in content.lines().enumerate() {
                let found = if let Some(ref re) = regex_pattern {
                    re.is_match(line)
                } else if let Some(ref re) = whole_word_pattern {
                    re.is_match(line)
                } else {
                    // Simple substring matching
                    if case_sensitive {
                        line.contains(&search_text)
                    } else {
                        line.to_lowercase().contains(&search_lower)
                    }
                };

                if found {
                    matches.push(SearchMatch {
                        line_number: line_num + 1,
                        line: line.to_string(),
                    });
                }
            }

            if !matches.is_empty() {
                let relative = path
                    .strip_prefix(cwd_path)
                    .unwrap_or(path)
                    .to_string_lossy()
                    .to_string();

                results.push(FileSearchResult {
                    relative_path: relative,
                    matches,
                });
            }
        }
    }

    Ok(SearchResponse { results })
}
