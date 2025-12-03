// import React, { useState, useRef, useEffect } from "react";
// import "../styles/ContextPanel.css";

// const ContextPanel = ({ filesInContext = [], onRemoveFile, onAddFile }) => {
//   const [isExpanded, setIsExpanded] = useState(false);
//   const [isDraggingOver, setIsDraggingOver] = useState(false);
//   const [isGlobalDragging, setIsGlobalDragging] = useState(false);
//   const dropZoneRef = useRef(null);

//   // Track global drag events
//   useEffect(() => {
//     const handleGlobalDragStart = () => setIsGlobalDragging(true);
//     const handleGlobalDragEnd = () => setIsGlobalDragging(false);

//     document.addEventListener("dragstart", handleGlobalDragStart);
//     document.addEventListener("dragend", handleGlobalDragEnd);
//     document.addEventListener("drop", handleGlobalDragEnd);

//     return () => {
//       document.removeEventListener("dragstart", handleGlobalDragStart);
//       document.removeEventListener("dragend", handleGlobalDragEnd);
//       document.removeEventListener("drop", handleGlobalDragEnd);
//     };
//   }, []);

//   const handleDragOver = (e) => {
//     e.preventDefault();
//     e.stopPropagation();
//     setIsDraggingOver(true);
//   };

//   const handleDragLeave = (e) => {
//     e.preventDefault();
//     e.stopPropagation();
//     setIsDraggingOver(false);
//   };

//   const handleDrop = (e) => {
//     e.preventDefault();
//     e.stopPropagation();
//     setIsDraggingOver(false);

//     // Handle file drop from file explorer
//     const fileData = e.dataTransfer.getData("application/json");
//     if (fileData) {
//       try {
//         const file = JSON.parse(fileData);
//         // Check if file is already in context
//         const alreadyExists = filesInContext.some((f) => f.path === file.path);
//         if (!alreadyExists) {
//           onAddFile(file);
//         }
//       } catch (error) {
//         console.error("Error parsing dropped file:", error);
//       }
//     }

//     // Handle image paste/drop
//     const files = e.dataTransfer.files;
//     if (files.length > 0) {
//       Array.from(files).forEach((file) => {
//         if (file.type.startsWith("image/")) {
//           const imageFile = {
//             name: file.name,
//             path: URL.createObjectURL(file),
//             type: "image",
//             size: file.size,
//           };
//           onAddFile(imageFile);
//         }
//       });
//     }
//   };

//   const handlePaste = (e) => {
//     const items = e.clipboardData.items;
//     for (let i = 0; i < items.length; i++) {
//       if (items[i].type.indexOf("image") !== -1) {
//         const blob = items[i].getAsFile();
//         const imageFile = {
//           name: `pasted-image-${Date.now()}.png`,
//           path: URL.createObjectURL(blob),
//           type: "image",
//           size: blob.size,
//         };
//         onAddFile(imageFile);
//       }
//     }
//   };

//   useEffect(() => {
//     // Add paste event listener to document when panel is expanded
//     if (isExpanded) {
//       document.addEventListener("paste", handlePaste);
//       return () => document.removeEventListener("paste", handlePaste);
//     }
//   }, [isExpanded]);

//   return (
//     <div
//       className={`context-panel ${isGlobalDragging ? "dragging-active" : ""}`}
//     >
//       <button
//         className="context-panel-toggle"
//         onClick={() => setIsExpanded(!isExpanded)}
//       >
//         <div className="context-panel-header">
//           {isGlobalDragging && !isExpanded && (
//             <div className="drag-indicator">
//               <svg
//                 width="12"
//                 height="12"
//                 viewBox="0 0 16 16"
//                 fill="none"
//                 xmlns="http://www.w3.org/2000/svg"
//               >
//                 <circle cx="8" cy="8" r="6" fill="currentColor" />
//               </svg>
//             </div>
//           )}
//           <svg
//             className="context-icon"
//             width="16"
//             height="16"
//             viewBox="0 0 16 16"
//             fill="none"
//             xmlns="http://www.w3.org/2000/svg"
//           >
//             <path
//               d="M2 4.5C2 4.22386 2.22386 4 2.5 4H13.5C13.7761 4 14 4.22386 14 4.5C14 4.77614 13.7761 5 13.5 5H2.5C2.22386 5 2 4.77614 2 4.5Z"
//               fill="currentColor"
//             />
//             <path
//               d="M2 8C2 7.72386 2.22386 7.5 2.5 7.5H13.5C13.7761 7.5 14 7.72386 14 8C14 8.27614 13.7761 8.5 13.5 8.5H2.5C2.22386 8.5 2 8.27614 2 8Z"
//               fill="currentColor"
//             />
//             <path
//               d="M2.5 11C2.22386 11 2 11.2239 2 11.5C2 11.7761 2.22386 12 2.5 12H13.5C13.7761 12 14 11.7761 14 11.5C14 11.2239 13.7761 11 13.5 11H2.5Z"
//               fill="currentColor"
//             />
//           </svg>
//           <span className="context-panel-title">
//             Context ({filesInContext.length})
//           </span>
//           <svg
//             className={`context-chevron ${isExpanded ? "expanded" : ""}`}
//             width="12"
//             height="12"
//             viewBox="0 0 16 16"
//             fill="none"
//             xmlns="http://www.w3.org/2000/svg"
//           >
//             <path
//               d="M4 6L8 10L12 6"
//               stroke="currentColor"
//               strokeWidth="1.5"
//               strokeLinecap="round"
//               strokeLinejoin="round"
//             />
//           </svg>
//         </div>
//       </button>

//       {isExpanded && (
//         <div
//           ref={dropZoneRef}
//           className={`context-panel-content ${
//             isDraggingOver ? "drag-over" : ""
//           }`}
//           onDragOver={handleDragOver}
//           onDragLeave={handleDragLeave}
//           onDrop={handleDrop}
//         >
//           {isDraggingOver && (
//             <div className="drop-overlay">
//               <svg
//                 width="48"
//                 height="48"
//                 viewBox="0 0 24 24"
//                 fill="none"
//                 xmlns="http://www.w3.org/2000/svg"
//               >
//                 <path
//                   d="M12 5V19M5 12H19"
//                   stroke="currentColor"
//                   strokeWidth="2"
//                   strokeLinecap="round"
//                 />
//               </svg>
//               <span>Drop file here</span>
//             </div>
//           )}
//           {filesInContext.length === 0 ? (
//             <div className="context-empty">
//               <p>No files in context</p>
//               <span className="context-hint">
//                 Drag files here or paste images (Ctrl/Cmd+V)
//               </span>
//             </div>
//           ) : (
//             <div className="context-files-list">
//               {filesInContext.map((file, index) => (
//                 <div key={index} className="context-file-item">
//                   {file.type === "image" ? (
//                     <img
//                       src={file.path}
//                       alt={file.name}
//                       className="context-image-preview"
//                     />
//                   ) : (
//                     <svg
//                       className="file-icon"
//                       width="14"
//                       height="14"
//                       viewBox="0 0 16 16"
//                       fill="none"
//                       xmlns="http://www.w3.org/2000/svg"
//                     >
//                       <path
//                         d="M9.5 1H3.5C2.67157 1 2 1.67157 2 2.5V13.5C2 14.3284 2.67157 15 3.5 15H12.5C13.3284 15 14 14.3284 14 13.5V5.5L9.5 1Z"
//                         stroke="currentColor"
//                         strokeWidth="1"
//                         fill="none"
//                       />
//                       <path
//                         d="M9.5 1V5.5H14"
//                         stroke="currentColor"
//                         strokeWidth="1"
//                         fill="none"
//                       />
//                     </svg>
//                   )}
//                   <span className="file-name" title={file.path}>
//                     {file.name}
//                   </span>
//                   <button
//                     className="remove-file-btn"
//                     onClick={() => onRemoveFile(index)}
//                     title="Remove from context"
//                   >
//                     <svg
//                       width="12"
//                       height="12"
//                       viewBox="0 0 16 16"
//                       fill="none"
//                       xmlns="http://www.w3.org/2000/svg"
//                     >
//                       <path
//                         d="M12 4L4 12M4 4L12 12"
//                         stroke="currentColor"
//                         strokeWidth="1.5"
//                         strokeLinecap="round"
//                       />
//                     </svg>
//                   </button>
//                 </div>
//               ))}
//             </div>
//           )}

//           <button className="add-context-btn" onClick={onAddFile}>
//             <svg
//               width="14"
//               height="14"
//               viewBox="0 0 16 16"
//               fill="none"
//               xmlns="http://www.w3.org/2000/svg"
//             >
//               <path
//                 d="M8 3V13M3 8H13"
//                 stroke="currentColor"
//                 strokeWidth="1.5"
//                 strokeLinecap="round"
//               />
//             </svg>
//             Add file to context
//           </button>
//         </div>
//       )}
//     </div>
//   );
// };

// export default ContextPanel;


import React, { useState, useRef, useEffect } from "react";
import "../styles/ContextPanel.css";

const ContextPanel = ({ filesInContext = [], onRemoveFile, onAddFile }) => {
  const [isExpanded, setIsExpanded] = useState(false);
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [isGlobalDragging, setIsGlobalDragging] = useState(false);
  const dropZoneRef = useRef(null);

  // Track global drag events
  useEffect(() => {
    const handleGlobalDragStart = () => setIsGlobalDragging(true);
    const handleGlobalDragEnd = () => setIsGlobalDragging(false);

    document.addEventListener("dragstart", handleGlobalDragStart);
    document.addEventListener("dragend", handleGlobalDragEnd);
    document.addEventListener("drop", handleGlobalDragEnd);

    return () => {
      document.removeEventListener("dragstart", handleGlobalDragStart);
      document.removeEventListener("dragend", handleGlobalDragEnd);
      document.removeEventListener("drop", handleGlobalDragEnd);
    };
  }, []);

  const handleDragOver = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingOver(true);
  };

  const handleDragLeave = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingOver(false);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingOver(false);

    // Handle file drop from file explorer
    const fileData = e.dataTransfer.getData("application/json");
    if (fileData) {
      try {
        const file = JSON.parse(fileData);
        // Check if file is already in context
        const alreadyExists = filesInContext.some((f) => f.path === file.path);
        if (!alreadyExists) {
          onAddFile(file);
        }
      } catch (error) {
        console.error("Error parsing dropped file:", error);
      }
    }

    // Handle image paste/drop
    const files = e.dataTransfer.files;
    if (files.length > 0) {
      Array.from(files).forEach((file) => {
        if (file.type.startsWith("image/")) {
          const imageFile = {
            name: file.name,
            path: URL.createObjectURL(file),
            type: "image",
            size: file.size,
          };
          onAddFile(imageFile);
        }
      });
    }
  };

  const handlePaste = (e) => {
    const items = e.clipboardData.items;
    for (let i = 0; i < items.length; i++) {
      if (items[i].type.indexOf("image") !== -1) {
        const blob = items[i].getAsFile();
        const imageFile = {
          name: `pasted-image-${Date.now()}.png`,
          path: URL.createObjectURL(blob),
          type: "image",
          size: blob.size,
        };
        onAddFile(imageFile);
      }
    }
  };

  const handleAddAllMainFiles = async () => {
    // Get workspace structure from FileExplorer
    const structure = window.workspaceStructure;

    if (!structure) {
      alert('Please open a folder first');
      return;
    }

    console.log('🔍 Scanning for main files...');

    // Define important files to auto-add
    const importantFiles = [
      'package.json',
      'tsconfig.json',
      'README.md',
      '.env.example',
      'vite.config.ts',
      'tailwind.config.js',
    ];

    const mainFolders = ['src', 'app', 'components', 'pages'];

    // Recursive function to find files
    const findFiles = (node, matches = []) => {
      if (node.type === 'file') {
        // Check if it's an important file
        if (importantFiles.includes(node.name)) {
          matches.push(node);
        }
        // Or in a main folder at root level
        const parts = node.path.split('/');
        if (parts.length === 2 && mainFolders.includes(parts[0])) {
          matches.push(node);
        }
      } else if (node.children) {
        node.children.forEach(child => findFiles(child, matches));
      }
      return matches;
    };

    const foundFiles = findFiles(structure);
    console.log('📁 Found files:', foundFiles.length);

    // Add to context
    let addedCount = 0;
    foundFiles.forEach(file => {
      if (!filesInContext.find(f => f.path === file.path)) {
        onAddFile(file);
        console.log('➕ Added:', file.name);
        addedCount++;
      }
    });

    alert(`Added ${addedCount} main files to context`);
  };

  useEffect(() => {
    // Add paste event listener to document when panel is expanded
    if (isExpanded) {
      document.addEventListener("paste", handlePaste);
      return () => document.removeEventListener("paste", handlePaste);
    }
  }, [isExpanded]);

  return (
    <div
      className={`context-panel ${isGlobalDragging ? "dragging-active" : ""}`}
    >
      <button
        className="context-panel-toggle"
        onClick={() => setIsExpanded(!isExpanded)}
      >
        <div className="context-panel-header">
          {isGlobalDragging && !isExpanded && (
            <div className="drag-indicator">
              <svg
                width="12"
                height="12"
                viewBox="0 0 16 16"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
              >
                <circle cx="8" cy="8" r="6" fill="currentColor" />
              </svg>
            </div>
          )}
          <svg
            className="context-icon"
            width="16"
            height="16"
            viewBox="0 0 16 16"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
          >
            <path
              d="M2 4.5C2 4.22386 2.22386 4 2.5 4H13.5C13.7761 4 14 4.22386 14 4.5C14 4.77614 13.7761 5 13.5 5H2.5C2.22386 5 2 4.77614 2 4.5Z"
              fill="currentColor"
            />
            <path
              d="M2 8C2 7.72386 2.22386 7.5 2.5 7.5H13.5C13.7761 7.5 14 7.72386 14 8C14 8.27614 13.7761 8.5 13.5 8.5H2.5C2.22386 8.5 2 8.27614 2 8Z"
              fill="currentColor"
            />
            <path
              d="M2.5 11C2.22386 11 2 11.2239 2 11.5C2 11.7761 2.22386 12 2.5 12H13.5C13.7761 12 14 11.7761 14 11.5C14 11.2239 13.7761 11 13.5 11H2.5Z"
              fill="currentColor"
            />
          </svg>
          <span className="context-panel-title">
            Context ({filesInContext.length})
          </span>
          <svg
            className={`context-chevron ${isExpanded ? "expanded" : ""}`}
            width="12"
            height="12"
            viewBox="0 0 16 16"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
          >
            <path
              d="M4 6L8 10L12 6"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </div>
      </button>

      {isExpanded && (
        <div
          ref={dropZoneRef}
          className={`context-panel-content ${isDraggingOver ? "drag-over" : ""
            }`}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
        >
          {isDraggingOver && (
            <div className="drop-overlay">
              <svg
                width="48"
                height="48"
                viewBox="0 0 24 24"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
              >
                <path
                  d="M12 5V19M5 12H19"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
              </svg>
              <span>Drop file here</span>
            </div>
          )}
          {filesInContext.length === 0 ? (
            <div className="context-empty">
              <p>No files in context</p>
              <span className="context-hint">
                Drag files here or paste images (Ctrl/Cmd+V)
              </span>
            </div>
          ) : (
            <div className="context-files-list">
              {filesInContext.map((file, index) => (
                <div key={index} className="context-file-item">
                  {file.type === "image" ? (
                    <img
                      src={file.path}
                      alt={file.name}
                      className="context-image-preview"
                    />
                  ) : (
                    <svg
                      className="file-icon"
                      width="14"
                      height="14"
                      viewBox="0 0 16 16"
                      fill="none"
                      xmlns="http://www.w3.org/2000/svg"
                    >
                      <path
                        d="M9.5 1H3.5C2.67157 1 2 1.67157 2 2.5V13.5C2 14.3284 2.67157 15 3.5 15H12.5C13.3284 15 14 14.3284 14 13.5V5.5L9.5 1Z"
                        stroke="currentColor"
                        strokeWidth="1"
                        fill="none"
                      />
                      <path
                        d="M9.5 1V5.5H14"
                        stroke="currentColor"
                        strokeWidth="1"
                        fill="none"
                      />
                    </svg>
                  )}
                  <span className="file-name" title={file.path}>
                    {file.name}
                  </span>
                  <button
                    className="remove-file-btn"
                    onClick={() => onRemoveFile(index)}
                    title="Remove from context"
                  >
                    <svg
                      width="12"
                      height="12"
                      viewBox="0 0 16 16"
                      fill="none"
                      xmlns="http://www.w3.org/2000/svg"
                    >
                      <path
                        d="M12 4L4 12M4 4L12 12"
                        stroke="currentColor"
                        strokeWidth="1.5"
                        strokeLinecap="round"
                      />
                    </svg>
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="context-actions">
            <button className="add-context-btn" onClick={handleAddAllMainFiles}>
              <svg
                width="14"
                height="14"
                viewBox="0 0 16 16"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
              >
                <path
                  d="M8 3V13M3 8H13"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                />
              </svg>
              Add Main Files
            </button>

            <button className="add-context-btn" onClick={onAddFile}>
              <svg
                width="14"
                height="14"
                viewBox="0 0 16 16"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
              >
                <path
                  d="M8 3V13M3 8H13"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                />
              </svg>
              Add file to context
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default ContextPanel;