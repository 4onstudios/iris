# AIRIS Quick Reference: File Operations API

## Import

```javascript
import {
  readFileContent,
  writeFileContent,
  isFileWritable,
  isFileModified,
  getFileMetadata,
  createAutoSave,
  saveFileWithFeedback,
} from "../library/fileOperations";
```

## Basic Operations

### Read File

```javascript
const content = await readFileContent(fileHandle);
```

### Write File

```javascript
await writeFileContent(fileHandle, content, filePath);
```

### Check if Writable

```javascript
const canWrite = await isFileWritable(fileHandle);
if (!canWrite) {
  alert("File is read-only or permissions not granted");
}
```

### Check if Modified

```javascript
const hasChanges = await isFileModified(fileHandle, currentContent);
```

### Get Metadata

```javascript
const info = await getFileMetadata(fileHandle);
// { name, size, lastModified, isReadOnly }
```

## Advanced: Auto-Save

### Basic Auto-Save

```javascript
const autoSave = createAutoSave(fileHandle, filePath, {
  delay: 2000 // 2 seconds
});

// In your CodeMirror onChange handler
onChange={(newContent) => {
  autoSave(newContent);
}}
```

### Auto-Save with Callbacks

```javascript
const autoSave = createAutoSave(fileHandle, filePath, {
  delay: 3000,
  onSave: (path) => {
    console.log("✅ Saved:", path);
    showNotification("File saved successfully");
  },
  onError: (err) => {
    console.error("❌ Save failed:", err);
    showNotification("Save failed: " + err.message);
  },
});
```

## Save with Feedback

```javascript
const result = await saveFileWithFeedback(fileHandle, content, filePath);

if (result.success) {
  alert("✅ " + result.message);
} else {
  alert("❌ " + result.message);
}
```

## File Handle Types

### Desktop (Tauri)

```javascript
{
  isTauri: true,
  path: '/absolute/path/to/file.js'
}
```

### Web (File System Access API)

```javascript
FileSystemFileHandle; // Native browser object
```

## Contributing to This Document

Found something outdated or unclear? Open a pull request with a docs-only fix.

- Keep examples aligned with current source files in `src/library` and `src/containers`
- Include a short before/after note in your PR description
- For broader context, see the docs index in `README.md`

## Error Handling

```javascript
try {
  await writeFileContent(fileHandle, content, filePath);
} catch (err) {
  if (err.message.includes("Permission denied")) {
    // Handle permission error
  } else if (err.message.includes("File not found")) {
    // Handle missing file
  } else {
    // Other errors
  }
}
```

## Platform Detection

```javascript
import { isTauri } from "../library/tauri";
import { hasFileSystemAccess } from "../library/fileOperations";

if (isTauri()) {
  console.log("Running in Tauri desktop mode");
} else if (hasFileSystemAccess()) {
  console.log("Running in web with File System Access API");
} else {
  console.log("Running in legacy web mode");
}
```

## Common Patterns

### Save Button with Modification Tracking

```javascript
const [isModified, setIsModified] = useState(false);
const [originalContent, setOriginalContent] = useState("");

const handleChange = (newContent) => {
  setIsModified(newContent !== originalContent);
};

const handleSave = async () => {
  await writeFileContent(fileHandle, content, filePath);
  setOriginalContent(content);
  setIsModified(false);
};

<button onClick={handleSave} disabled={!isModified}>
  {isModified ? "💾 Save*" : "💾 Saved"}
</button>;
```

### File Watcher Pattern

```javascript
useEffect(() => {
  const checkForChanges = async () => {
    const diskContent = await readFileContent(fileHandle);
    if (diskContent !== editorContent) {
      const reload = confirm("File changed on disk. Reload?");
      if (reload) {
        setEditorContent(diskContent);
      }
    }
  };

  const interval = setInterval(checkForChanges, 5000);
  return () => clearInterval(interval);
}, [fileHandle, editorContent]);
```

## Keyboard Shortcuts

Add to your component:

```javascript
useEffect(() => {
  const handleKeyDown = (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key === "s") {
      e.preventDefault();
      handleSave();
    }
  };

  document.addEventListener("keydown", handleKeyDown);
  return () => document.removeEventListener("keydown", handleKeyDown);
}, [handleSave]);
```

## Best Practices

1. ✅ Always check `isFileWritable()` before saving
2. ✅ Use debouncing for auto-save (2-5 seconds)
3. ✅ Show visual indicators for unsaved changes
4. ✅ Handle permissions properly in web mode
5. ✅ Cache file handles in IndexedDB
6. ✅ Provide clear error messages to users
7. ✅ Test on both desktop and web platforms

## Common Issues

### Issue: "Permission denied"

```javascript
// Web mode - request permission
const opts = { mode: "readwrite" };
await fileHandle.requestPermission(opts);
```

### Issue: "File handle not writable"

```javascript
// User needs to re-open folder with File System Access API
alert('Please re-open the folder using "Open Folder" button');
```

### Issue: Auto-save too frequent

```javascript
// Increase debounce delay
const autoSave = createAutoSave(fileHandle, filePath, {
  delay: 5000, // 5 seconds instead of 2
});
```

## Links

- Full Guide: [FILE_OPERATIONS_GUIDE.md](FILE_OPERATIONS_GUIDE.md)
- Implementation: [src/library/fileOperations.tsx](src/library/fileOperations.tsx)
- Editor integration: [src/containers/CodeEditor.tsx](src/containers/CodeEditor.tsx)
