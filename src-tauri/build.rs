fn main() {
    // Forward the target triple so main.rs can resolve the sidecar binary name
    if let Ok(target) = std::env::var("TARGET") {
        println!("cargo:rustc-env=TARGET_TRIPLE={}", target);
    }
    tauri_build::build()
}
