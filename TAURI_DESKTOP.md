# Airis Desktop App (Tauri)

Airis now supports running as a **native desktop application** on macOS, Windows, and Linux using [Tauri](https://tauri.app/).

## 🚀 Benefits of Desktop App

- ✅ **Native Performance** - Faster than browser, uses system WebView
- ✅ **Offline Support** - Work without internet connection
- ✅ **Native File System** - Direct access to your project files
- ✅ **System Integration** - Native menus, shortcuts, and notifications
- ✅ **Smaller Bundle** - ~3MB vs Electron's ~100MB
- ✅ **Better Security** - Rust backend with fine-grained permissions
- ✅ **Auto-Updates** - Seamless updates without browser

## 📋 Prerequisites

### macOS

```bash
# Install Xcode Command Line Tools
xcode-select --install

# Install Rust
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
```

### Windows

1. Install [Microsoft C++ Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/)
2. Install [Rust](https://www.rust-lang.org/tools/install)
3. Install [WebView2](https://developer.microsoft.com/en-us/microsoft-edge/webview2/)

### Linux

```bash
# Debian/Ubuntu
sudo apt update
sudo apt install libwebkit2gtk-4.0-dev \
    build-essential \
    curl \
    wget \
    file \
    libssl-dev \
    libgtk-3-dev \
    libayatana-appindicator3-dev \
    librsvg2-dev

# Fedora
sudo dnf install webkit2gtk4.0-devel \
    openssl-devel \
    curl \
    wget \
    file \
    libappindicator-gtk3-devel \
    librsvg2-devel

# Arch
sudo pacman -S webkit2gtk \
    base-devel \
    curl \
    wget \
    file \
    openssl \
    appmenu-gtk-module \
    gtk3 \
    libappindicator-gtk3 \
    librsvg

# Install Rust
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
```

## 🛠️ Development

### Run in Development Mode

```bash
npm run tauri:dev
```

This will:

1. Start the webpack dev server on port 3000
2. Launch the Tauri desktop app
3. Enable hot-reload for both frontend and backend

### Build for Production

```bash
npm run tauri:build
```

This creates platform-specific installers in `src-tauri/target/release/bundle/`:

- **macOS**: `.app`, `.dmg`
- **Windows**: `.exe`, `.msi`
- **Linux**: `.deb`, `.AppImage`

## 🎯 Using Tauri Features

### Import Tauri Utilities

```javascript
import tauri from "./library/tauri";

// Check if running in desktop app
if (tauri.isTauri()) {
  console.log("Running in Tauri desktop app!");
}
```

### File System Operations

```javascript
import { fileSystem } from "./library/tauri";

// Read file
const content = await fileSystem.readFile("/path/to/file.js");

// Write file
await fileSystem.writeFile("/path/to/file.js", 'console.log("Hello");');

// Open file dialog
const filePath = await fileSystem.openFileDialog({
  multiple: false,
  filters: [
    {
      name: "JavaScript",
      extensions: ["js", "jsx"],
    },
  ],
});

// Save file dialog
const savePath = await fileSystem.saveFileDialog({
  defaultPath: "code.js",
  filters: [
    {
      name: "JavaScript",
      extensions: ["js"],
    },
  ],
});
```

### Window Operations

```javascript
import { windowOps } from "./library/tauri";

// Minimize window
await windowOps.minimize();

// Toggle maximize
await windowOps.toggleMaximize();

// Set window title
await windowOps.setTitle("Airis - Editing main.js");

// Close window
await windowOps.close();
```

### Clipboard

```javascript
import { clipboard } from "./library/tauri";

// Copy to clipboard
await clipboard.writeText("Hello, Tauri!");

// Read from clipboard
const text = await clipboard.readText();
```

### Notifications

```javascript
import { notifications } from "./library/tauri";

// Request permission
await notifications.requestPermission();

// Send notification
await notifications.send("Build Complete", "Your code compiled successfully!");
```

### Open URLs

```javascript
import { shell } from "./library/tauri";

// Open in default browser
await shell.open("https://github.com/osimuka/iris");
```

## 📁 Project Structure

```
iris/
├── src/                    # React app source
│   ├── library/
│   │   └── tauri.js       # Tauri integration utilities
│   └── ...
├── src-tauri/             # Tauri/Rust backend
│   ├── src/
│   │   ├── main.rs        # Entry point
│   │   └── lib.rs         # App logic & commands
│   ├── tauri.conf.json    # Tauri configuration
│   ├── Cargo.toml         # Rust dependencies
│   └── icons/             # App icons
├── build/                 # Webpack output (production)
└── package.json           # NPM scripts
```

## ⚙️ Configuration

### Tauri Config (`src-tauri/tauri.conf.json`)

Key settings:

- **productName**: "Airis"
- **identifier**: "com.4onstudios.airis"
- **Window size**: 1400x900 (min 1024x768)
- **Dev URL**: http://localhost:3000
- **Build output**: ../build

### Add Custom Commands (Rust)

Edit `src-tauri/src/lib.rs`:

```rust
#[tauri::command]
fn my_custom_command(arg: &str) -> String {
    format!("Got: {}", arg)
}

pub fn run() {
  tauri::Builder::default()
    .invoke_handler(tauri::generate_handler![
      greet,
      my_custom_command  // Add here
    ])
    // ...
}
```

Call from JavaScript:

```javascript
import { invoke } from "@tauri-apps/api";

const result = await invoke("my_custom_command", { arg: "Hello" });
console.log(result); // "Got: Hello"
```

## 🔒 Permissions & Security

Tauri uses a **security-first** approach with explicit permissions.

### File System Scope

Add to `tauri.conf.json`:

```json
{
  "tauri": {
    "allowlist": {
      "fs": {
        "all": false,
        "readFile": true,
        "writeFile": true,
        "scope": ["$HOME/Documents/**", "$APPDATA/**"]
      }
    }
  }
}
```

### Window Permissions

```json
{
  "tauri": {
    "allowlist": {
      "window": {
        "all": false,
        "minimize": true,
        "maximize": true,
        "close": true,
        "setTitle": true
      }
    }
  }
}
```

## 🎨 App Icons

Place icons in `src-tauri/icons/`:

- `32x32.png`
- `128x128.png`
- `128x128@2x.png`
- `icon.icns` (macOS)
- `icon.ico` (Windows)

Generate icons from a 1024x1024 PNG:

```bash
npm install -g @tauri-apps/tauricon
tauricon path/to/icon.png
```

## 📦 Distribution

### Code Signing (macOS)

```bash
# Set environment variables
export APPLE_CERTIFICATE=...
export APPLE_CERTIFICATE_PASSWORD=...
export APPLE_ID=...
export APPLE_PASSWORD=...

npm run tauri:build
```

### Code Signing (Windows)

Configure in `tauri.conf.json`:

```json
{
  "tauri": {
    "bundle": {
      "windows": {
        "certificateThumbprint": "YOUR_THUMBPRINT",
        "digestAlgorithm": "sha256"
      }
    }
  }
}
```

## 🐛 Debugging

### View Console Logs

```bash
# Development
npm run tauri:dev

# Check Rust logs
export RUST_LOG=debug
npm run tauri:dev
```

### Browser DevTools

- **macOS/Linux**: `Cmd/Ctrl + Shift + I`
- **Windows**: `F12`

Or right-click and select "Inspect Element"

## 🔄 Fallback to Web

The `tauri.js` utility automatically falls back to web APIs when not running in Tauri:

```javascript
import { fileSystem } from "./library/tauri";

// In desktop: Uses Tauri file system
// In browser: Uses HTML file input
const file = await fileSystem.openFileDialog();
```

## 📚 Resources

- [Tauri Documentation](https://tauri.app/)
- [Tauri API Reference](https://tauri.app/v1/api/js/)
- [Rust Book](https://doc.rust-lang.org/book/)
- [Airis GitHub](https://github.com/osimuka/iris)

## 🤝 Contributing

To contribute to desktop features:

1. Make changes to frontend: `src/`
2. Make changes to backend: `src-tauri/src/`
3. Test in development: `npm run tauri:dev`
4. Build and test production: `npm run tauri:build`

## 📝 Troubleshooting

### "Rust not found"

```bash
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
source $HOME/.cargo/env
```

### "WebView2 not found" (Windows)

Download and install: https://developer.microsoft.com/en-us/microsoft-edge/webview2/

### Build errors on Linux

Make sure all dependencies are installed (see Prerequisites above)

### Port already in use

Change port in both:

- `webpack.config.js` (devServer.port)
- `src-tauri/tauri.conf.json` (build.devUrl)

---

**Happy coding with Airis Desktop! 🚀**
