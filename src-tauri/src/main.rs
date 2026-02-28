// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::net::TcpStream;
use std::process::Command;
use std::time::Duration;

use std::sync::Arc;

mod search;
mod terminal;

use terminal::TerminalManager;

#[tauri::command]
fn greet(name: &str) -> String {
    format!("Hello, {}!", name)
}

fn check_server_running() -> bool {
    // Check if server is already running on port 8080
    TcpStream::connect_timeout(
        &"127.0.0.1:8080".parse().unwrap(),
        Duration::from_millis(500),
    )
    .is_ok()
}

fn start_server() -> Result<std::process::Child, std::io::Error> {
    // Try to find server.js in common locations
    let possible_paths = vec![
        std::env::current_dir().ok().map(|p| p.join("server.js")),
        std::env::current_exe()
            .ok()
            .and_then(|p| p.parent().map(|p| p.to_path_buf()))
            .map(|mut p| {
                // Try going up directories to find project root
                for _ in 0..5 {
                    let server_path = p.join("server.js");
                    if server_path.exists() {
                        return server_path;
                    }
                    if !p.pop() {
                        break;
                    }
                }
                p.join("server.js")
            }),
    ];

    for path_opt in possible_paths {
        if let Some(server_path) = path_opt {
            if server_path.exists() {
                println!("[server] Found server.js at: {:?}", server_path);

                return Command::new("node")
                    .arg(&server_path)
                    .current_dir(server_path.parent().unwrap())
                    .spawn();
            } else {
                println!("[server] server.js not found at: {:?}", server_path);
            }
        }
    }

    Err(std::io::Error::new(
        std::io::ErrorKind::NotFound,
        "Could not find server.js. Please start the server manually with 'npm start'",
    ))
}

fn main() {
    // Check if server is already running
    if check_server_running() {
        println!("[server] Already running on port 8080");
    } else {
        println!("[server] Not detected on port 8080, attempting to start...");

        // Try to start the backend server
        match start_server() {
            Ok(child) => {
                println!("[server] Started with PID: {}", child.id());
                println!("Waiting for server to be ready...");

                // Wait a bit for server to start
                std::thread::sleep(std::time::Duration::from_secs(2));

                if check_server_running() {
                    println!("[server] Ready");
                } else {
                    eprintln!("[server] May not be ready yet, continuing anyway...");
                }
            }
            Err(e) => {
                eprintln!("[server] Failed to start: {}", e);
                eprintln!("");
                eprintln!("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
                eprintln!("  MANUAL SERVER START REQUIRED");
                eprintln!("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
                eprintln!("");
                eprintln!("Please start the server manually:");
                eprintln!("  1. Open terminal in the project directory");
                eprintln!("  2. Run: npm start");
                eprintln!("  3. Keep the terminal running");
                eprintln!("");
                eprintln!("Or use the Makefile:");
                eprintln!("  make desktop  (starts server + app)");
                eprintln!("");
                eprintln!("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
            }
        }
    }

    tauri::Builder::default()
        .manage(Arc::new(TerminalManager::new()))
        .invoke_handler(tauri::generate_handler![
            greet,
            search::search_files,
            terminal::create_terminal,
            terminal::write_to_terminal,
            terminal::resize_terminal,
            terminal::close_terminal,
            terminal::pause_terminal_output,
            terminal::resume_terminal_output,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
