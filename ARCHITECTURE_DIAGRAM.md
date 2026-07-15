# Architecture Diagram: File Operations

```
┌─────────────────────────────────────────────────────────────────────────┐
│                        IRIS EDITOR APPLICATION                          │
└─────────────────────────────────────────────────────────────────────────┘
                                    │
                                    ▼
┌─────────────────────────────────────────────────────────────────────────┐
│                       CodeMirror 6 Text Editor                          │
│                    (src/containers/CodeEditor.tsx)                      │
│                                                                         │
│  Features:                                                              │
│  • Real-time modification tracking                                     │
│  • Visual indicators (● for unsaved changes)                           │
│  • Smart save button states                                            │
│  • File-specific change tracking                                       │
│  • Syntax highlighting & code folding                                  │
└─────────────────────────────────────────────────────────────────────────┘
                                    │
                                    ▼
┌─────────────────────────────────────────────────────────────────────────┐
│                   Unified File Operations Layer                         │
│                   (src/library/fileOperations.tsx)                      │
│                                                                         │
│  API Functions:                                                         │
│  ├─ readFileContent(fileHandle)                                        │
│  ├─ writeFileContent(fileHandle, content, path)                        │
│  ├─ isFileWritable(fileHandle)                                         │
│  ├─ isFileModified(fileHandle, content)                                │
│  ├─ getFileMetadata(fileHandle)                                        │
│  ├─ createAutoSave(fileHandle, path, options)                          │
│  └─ saveFileWithFeedback(fileHandle, content, path)                    │
└─────────────────────────────────────────────────────────────────────────┘
                                    │
                ┌───────────────────┴────────────────────┐
                │                                        │
                ▼                                        ▼
┌────────────────────────────────┐      ┌────────────────────────────────┐
│      DESKTOP MODE (Tauri)      │      │        WEB MODE (Browser)      │
│    src/library/tauri.ts        │      │   File System Access API       │
└────────────────────────────────┘      └────────────────────────────────┘
                │                                        │
                ▼                                        ▼
┌────────────────────────────────┐      ┌────────────────────────────────┐
│   Native File System (Rust)    │      │    Browser File System API     │
│                                │      │    + IndexedDB Caching         │
│  • Direct file access          │      │                                │
│  • Home-directory scope only   │      │  • Permission prompts          │
│  • Dotfiles supported in $HOME │      │  • Handle persistence          │
│  • Fast operations             │      │  • Web-based storage           │
└────────────────────────────────┘      └────────────────────────────────┘
                │                                        │
                └────────────────┬───────────────────────┘
                                 ▼
                    ┌─────────────────────────┐
                    │    Physical File        │
                    │    System / Disk        │
                    └─────────────────────────┘
```

## Data Flow: File Save Operation

### Desktop Mode (Tauri)

```
1. User edits in CodeMirror
          │
          ▼
2. onChange → setIsModified(true)
          │
          ▼
3. Visual indicator appears (●)
          │
          ▼
4. User clicks Save or presses Cmd+S
          │
          ▼
5. writeFileContent(fileHandle, content, path)
          │
          ▼
6. Tauri API → Rust → File System
          │
          ▼
7. File written to disk
          │
          ▼
8. setIsModified(false)
          │
          ▼
9. Visual indicator cleared
```

### Web Mode (File System Access API)

```
1. User edits in CodeMirror
          │
          ▼
2. onChange → setIsModified(true)
          │
          ▼
3. Visual indicator appears (●)
          │
          ▼
4. User clicks Save or presses Cmd+S
          │
          ▼
5. writeFileContent(fileHandle, content, path)
          │
          ▼
6. Check permissions
          │
          ├─ Granted → Continue
          │
          └─ Not granted → Request permission
                    │
                    ├─ Granted → Continue
                    │
                    └─ Denied → Show error
          │
          ▼
7. FileSystemFileHandle.createWritable()
          │
          ▼
8. Write content to writable stream
          │
          ▼
9. Close writable stream
          │
          ▼
10. Cache handle in IndexedDB
          │
          ▼
11. setIsModified(false)
          │
          ▼
12. Visual indicator cleared
```

## State Management

```
┌─────────────────────────────────────────┐
│         CodeEditor Component            │
├─────────────────────────────────────────┤
│  State Variables:                       │
│  • isModified: boolean                  │
│  • isSaving: boolean                    │
│  • initialContentRef: string            │
│                                         │
│  Effects:                               │
│  • Track document changes               │
│  • Reset on file switch                 │
│  • Update visual indicators             │
└─────────────────────────────────────────┘
          │
          ▼
┌─────────────────────────────────────────┐
│           App Component                 │
├─────────────────────────────────────────┤
│  State Variables:                       │
│  • currentFile: FileObject              │
│  • fileContents: Map<path, content>     │
│  • fileHandles: Map<path, handle>       │
│                                         │
│  Functions:                             │
│  • saveCurrentFile()                    │
│  • openFile()                           │
│  • switchTab()                          │
└─────────────────────────────────────────┘
          │
          ▼
┌─────────────────────────────────────────┐
│        Workspace Context                │
├─────────────────────────────────────────┤
│  • workspaceRoot: string                │
│  • workspaceName: string                │
│  • currentFile: FileObject              │
│                                         │
│  Methods:                               │
│  • updateWorkspace()                    │
│  • updateCurrentFile()                  │
│  • clearWorkspace()                     │
└─────────────────────────────────────────┘
```

## File Handle Structure

### Desktop (Tauri)

```javascript
{
  isTauri: true,
  path: "/Users/username/project/src/file.js",
  name: "file.js"
}
```

### Web (File System Access API)

```javascript
FileSystemFileHandle {
  kind: "file",
  name: "file.js",

  // Methods
  getFile(): Promise<File>
  createWritable(): Promise<FileSystemWritableFileStream>
  queryPermission(opts): Promise<"granted"|"denied"|"prompt">
  requestPermission(opts): Promise<"granted"|"denied">
}
```

## Persistence Layer (Web Mode)

```
┌─────────────────────────────────────────┐
│           IndexedDB                     │
│         "CodeEditorFS"                  │
├─────────────────────────────────────────┤
│  Object Store: "directoryHandles"      │
│  ├─ key: "rootDirectory"                │
│  └─ value: FileSystemDirectoryHandle    │
│                                         │
│  Object Store: "fileHandles"            │
│  ├─ key: "/path/to/file.js"             │
│  ├─ value: FileSystemFileHandle         │
│  └─ timestamp: 1703001234567            │
├─────────────────────────────────────────┤
│         localStorage                    │
│  ├─ "openTabs": [tab objects]           │
│  └─ "activeTab": "tab-path"             │
└─────────────────────────────────────────┘
```

## Error Handling Flow

```
┌─────────────────────────────────────────┐
│         File Operation Attempt          │
└─────────────────────────────────────────┘
          │
          ▼
    ┌─────────┐
    │ Success?│
    └────┬────┘
         │
    ┌────┴────┐
    │         │
   Yes        No
    │         │
    ▼         ▼
┌────────┐  ┌──────────────────────┐
│ Return │  │   Error Analysis     │
│ Result │  └──────────────────────┘
└────────┘            │
                      ▼
              ┌───────────────┐
              │ Error Type?   │
              └───────────────┘
                      │
        ┌─────────────┼─────────────┐
        │             │             │
        ▼             ▼             ▼
  ┌──────────┐  ┌──────────┐  ┌──────────┐
  │Permission│  │Not Found │  │  Other   │
  │  Denied  │  │   Error  │  │  Errors  │
  └──────────┘  └──────────┘  └──────────┘
        │             │             │
        ▼             ▼             ▼
  ┌──────────┐  ┌──────────┐  ┌──────────┐
  │ Request  │  │  Prompt  │  │  Show    │
  │Permission│  │ Re-open  │  │  Error   │
  └──────────┘  └──────────┘  └──────────┘
```

## Component Relationships

```
                    index.tsx
                      │
        ┌─────────────┼─────────────┐
        │             │             │
        ▼             ▼             ▼
    Header       CodeEditor     Sidebar
                      │
        ┌─────────────┼─────────────┐
        │                           │
        ▼                           ▼
  TabBar Component         FileExplorer Component
        │                           │
        ▼                           ▼
  Shows open files          Shows workspace tree
  Highlights active         Handles file opening
  Modification indicators   Directory navigation
```

---

This architecture ensures:

- ✅ Platform independence
- ✅ Clean separation of concerns
- ✅ Reusable components
- ✅ Consistent user experience
- ✅ Easy maintenance and testing

## Contributing to This Document

Help keep this architecture reference accurate.

- Update file-path labels when implementation moves
- Keep desktop/web flow diagrams synchronized with current behavior
- Submit documentation updates through pull requests with brief rationale
