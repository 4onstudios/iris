# File Operations Implementation Guide

## Overview

The AIRIS editor now has unified file operations that work seamlessly across both **Desktop (Tauri)** and **Web** modes using CodeMirror 6 as the text editor.

## Architecture

### File System Abstraction Layer

```
┌─────────────────────────────────────────────────────┐
│              CodeMirror Editor                      │
│         (src/containers/CodeEditor.tsx)             │
└──────────────────┬──────────────────────────────────┘
                   │
                   ▼
┌─────────────────────────────────────────────────────┐
│        Unified File Operations API                  │
│      (src/library/fileOperations.tsx)               │
└──────────────┬────────────────────┬─────────────────┘
               │                    │
               ▼                    ▼
    ┌──────────────────┐  ┌────────────────────┐
    │   Desktop Mode   │  │     Web Mode       │
    │   (Tauri APIs)   │  │  (File System      │
    │                  │  │   Access API)      │
    └──────────────────┘  └────────────────────┘
```

## Features

### 1. **Unified API for Both Platforms**

```javascript
import {
  readFileContent,
  writeFileContent,
  isFileWritable,
} from "../library/fileOperations";

// Read file (works on both desktop and web)
const content = await readFileContent(fileHandle);

// Write file (works on both desktop and web)
await writeFileContent(fileHandle, content, filePath);

// Check if writable
const canWrite = await isFileWritable(fileHandle);
```

### 2. **File Modification Tracking**

The CodeEditor now tracks when a file has been modified:

```javascript
// Visual indicators:
// - Modified indicator (●) appears next to file path
// - Save button changes to green when file is modified
// - Save button shows "Save*" when changes exist
// - Save button shows "Saved" when no changes
```

### 3. **Auto-Save Feature** (Optional)

You can enable auto-save with debouncing:

```javascript
import { createAutoSave } from "../library/fileOperations";

// Create auto-save function with 2-second debounce
const autoSave = createAutoSave(fileHandle, filePath, {
  delay: 2000,
  onSave: (path) => {
    console.log("Auto-saved:", path);
  },
  onError: (err) => {
    console.error("Auto-save failed:", err);
  },
});

// Call this in your CodeMirror onChange handler
const handleChange = (newCode) => {
  autoSave(newCode);
};
```

### 4. **Save with Feedback**

```javascript
import { saveFileWithFeedback } from "../library/fileOperations";

const result = await saveFileWithFeedback(fileHandle, content, filePath);

if (result.success) {
  console.log("Saved:", result.path);
} else {
  console.error("Save failed:", result.message);
}
```

## Desktop (Tauri) Mode

### File Handle Structure

```javascript
{
  isTauri: true,
  path: '/absolute/path/to/file.js'
}
```

### Implementation

- Uses native Tauri file system APIs
- Direct file system access (no permission prompts)
- Works with absolute file paths
- Faster than web mode

## Web Mode

### File Handle Structure

```javascript
FileSystemFileHandle {
  // Native browser API object
  getFile(),
  createWritable(),
  queryPermission(),
  requestPermission()
}
```

### Implementation

- Uses File System Access API (Chrome, Edge)
- Requires user permission per file/directory
- Handles are persisted in IndexedDB
- Falls back gracefully for unsupported browsers

## Key Components

### 1. CodeEditor.tsx

**New State Variables:**

- `isModified` - Tracks if file has unsaved changes
- `isSaving` - Shows saving status
- `initialContentRef` - Stores original content for comparison

**Features:**

- Real-time modification tracking
- Visual feedback for unsaved changes
- Disabled save button when no changes
- Keyboard shortcut support (Cmd+S / Ctrl+S)

### 2. fileOperations.tsx

**Core Functions:**

- `readFileContent(fileHandle)` - Read file from disk
- `writeFileContent(fileHandle, content, filePath)` - Write file to disk
- `isFileWritable(fileHandle)` - Check write permissions
- `isFileModified(fileHandle, currentContent)` - Compare with disk
- `getFileMetadata(fileHandle)` - Get file info
- `createAutoSave(fileHandle, filePath, options)` - Auto-save with debounce
- `saveFileWithFeedback(fileHandle, content, filePath)` - Save with result

### 3. index.tsx

**Updated `saveCurrentFile` function:**

- Now uses unified file operations API
- Handles both Tauri and Web modes automatically
- Provides user feedback
- Updates file contents cache

## Usage Examples

### Basic File Save

```javascript
// In your component
const handleSave = async () => {
  if (!currentFile?.handle) {
    alert("No file open");
    return;
  }

  try {
    await writeFileContent(currentFile.handle, editorContent, currentFile.path);
    alert("Saved successfully!");
  } catch (err) {
    alert("Save failed: " + err.message);
  }
};
```

### Check if File Can Be Saved

```javascript
const canSave = await isFileWritable(currentFile.handle);
if (!canSave) {
  alert("Please re-open the file with write permissions");
}
```

### Compare with Disk Version

```javascript
const modified = await isFileModified(currentFile.handle, editorContent);

if (modified) {
  console.log("File has unsaved changes");
}
```

### Get File Information

```javascript
const metadata = await getFileMetadata(currentFile.handle);
console.log(metadata);
// {
//   name: 'example.js',
//   size: 1024,
//   lastModified: 1703001234567,
//   isReadOnly: false
// }
```

## Keyboard Shortcuts

- **Cmd+S (Mac) / Ctrl+S (Windows/Linux)**: Save current file
- **Cmd+B**: Toggle sidebar
- **Cmd+J**: Toggle chatbot
- **Cmd+K**: Toggle observability
- **Cmd+`**: Toggle terminal

## Visual Indicators

### Modified File

```
┌─────────────────────────────────────────────┐
│ src/example.js ●         💾 Save*           │
└─────────────────────────────────────────────┘
```

### Saved File

```
┌─────────────────────────────────────────────┐
│ src/example.js           💾 Saved           │
└─────────────────────────────────────────────┘
```

### Saving

```
┌─────────────────────────────────────────────┐
│ src/example.js         💾 Saving...         │
└─────────────────────────────────────────────┘
```

## Error Handling

### Web Mode: Permission Denied

```javascript
try {
  await writeFileContent(handle, content, path);
} catch (err) {
  if (err.message.includes("Permission denied")) {
    // Request permission again
    const opts = { mode: "readwrite" };
    await handle.requestPermission(opts);
    // Retry
    await writeFileContent(handle, content, path);
  }
}
```

### Legacy File Handle

```javascript
// Old file handles (File objects) can't be written to
if (!(await isFileWritable(handle))) {
  alert('Please re-open the folder using "Open Folder" to enable saving.');
}
```

## Best Practices

1. **Always check if file is writable** before attempting to save
2. **Track modifications** to avoid unnecessary disk writes
3. **Use debouncing** for auto-save to prevent excessive writes
4. **Provide visual feedback** for save status
5. **Cache file handles** in IndexedDB (web mode)
6. **Handle permissions properly** in web mode
7. **Test both Tauri and web modes** when making changes

## Future Enhancements

### Potential Features

- [ ] Conflict detection (file modified externally)
- [ ] Auto-reload on external changes
- [ ] Backup/history system
- [ ] Multi-file save (save all)
- [ ] Save on blur (when switching files)
- [ ] Undo save (revert to last saved)
- [ ] Diff view for unsaved changes

### Advanced Auto-Save

```javascript
// Example: Auto-save with conflict detection
const autoSave = createAutoSave(fileHandle, filePath, {
  delay: 2000,
  checkConflicts: true,
  onConflict: async (diskContent, editorContent) => {
    // Show diff modal
    const choice = await showConflictModal(diskContent, editorContent);
    return choice; // 'overwrite', 'merge', or 'cancel'
  },
});
```

## Testing

### Test Cases

1. ✅ Open file in web mode → modify → save → refresh → verify persistence
2. ✅ Open file in Tauri mode → modify → save → check file on disk
3. ✅ Modify file → close without saving → reopen → verify no changes
4. ✅ Modify file → save → verify indicator clears
5. ✅ Open file without write permission → verify save disabled
6. ✅ Switch between files → verify modification tracking per file

## Troubleshooting

### Problem: "Permission denied" in web mode

**Solution:** Re-open the folder using the "Open Folder" button to grant permissions.

### Problem: Save button disabled

**Cause:** File hasn't been modified or doesn't have write permissions.
**Solution:** Make changes to enable save, or check file permissions.

### Problem: Changes not persisting after refresh (web mode)

**Cause:** File handle not saved to IndexedDB.
**Solution:** Ensure `saveFileHandle()` is called after opening files.

### Problem: Auto-save too frequent

**Solution:** Increase the debounce delay in `createAutoSave()` options.

## API Reference

See [fileOperations.tsx](src/library/fileOperations.tsx) for complete API documentation.

---

**Implementation Date:** December 2025  
**CodeMirror Version:** 6.x  
**Platforms:** Desktop (Tauri v1), Web (File System Access API)

## Contributing to This Document

If this guide falls behind implementation, contributions are welcome.

- Keep architecture and code snippets aligned with `src/containers/CodeEditor.tsx` and `src/library/fileOperations.tsx`
- Update troubleshooting notes when behavior changes in web or desktop modes
- Open a pull request with a short summary of what was updated
