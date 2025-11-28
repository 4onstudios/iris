
async function readFileContent(tab) {
  try {
    if (tab.handle?.isTauri) {
      const tauri = await import("@tauri-apps/api");
      const { readTextFile } = tauri.fs;
      return await readTextFile(tab.handle.path);
    }

    if (tab.handle instanceof File) {
      return await tab.handle.text();
    }

    if (tab.handle && typeof tab.handle.getFile === 'function') {
      const file = await tab.handle.getFile();
      return await file.text();
    }

    return tab.content || '';
  } catch (error) {
    console.error(`Error reading ${tab.name}:`, error);
    throw new Error(`Failed to read ${tab.name}: ${error.message}`);
  }
}

/**
 * Send message to AI agent backend
 * 
 * @param {Object} params
 * @param {string} params.message - User's message
 * @param {Array} params.openTabs - Open files/tabs
 * @param {string} params.workspaceRoot - Workspace root path
 * @param {string} params.modelId - AI model ID
 * @param {AbortSignal} params.signal - Optional abort signal
 * @returns {Promise<Object>} Agent response
 */
export async function sendMessageToAgent({
  message,
  openTabs = [],
  workspaceRoot,
  modelId = 'gpt-4o',
  signal = null,
}) {
  try {
    console.log('\n📤 [Frontend] Preparing message for agent...');
    console.log('  - Message:', message.substring(0, 100) + '...');
    console.log('  - Open tabs:', openTabs.length);
    console.log('  - Workspace:', workspaceRoot);
    console.log('  - Model:', modelId);

    // Prepare files with their contents
    const filesInContext = await Promise.all(
      openTabs.map(async (tab) => {
        try {
          console.log(`  📄 Processing: ${tab.name}`);

          // For Tauri, send path only (backend will read it)
          if (tab.handle?.isTauri) {
            console.log(`    → Tauri mode: sending path`);
            return {
              name: tab.name,
              path: tab.handle.path,
              // Backend will read the file from filesystem
            };
          }

          // For web, send content
          const content = await readFileContent(tab);
          console.log(`    ✓ Content read: ${content.length} chars`);

          return {
            name: tab.name,
            path: tab.path,
            content: content,
          };
        } catch (error) {
          console.error(`✗ Error reading ${tab.name}:`, error.message);
          return {
            name: tab.name,
            path: tab.path,
            error: error.message,
          };
        }
      })
    );

    console.log(`\n✓ Prepared ${filesInContext.length} files for backend`);

    // Make API request to backend
    console.log('\n🌐 Sending to backend API...');
    const fetchOptions = {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        message,
        filesInContext,
        workspaceRoot,
        modelId,
      }),
    };

    if (signal) {
      fetchOptions.signal = signal;
    }

    const response = await fetch('/api/agent/chat', fetchOptions);

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.error || `API request failed: ${response.status}`);
    }

    const result = await response.json();
    console.log('✅ Response received from backend');
    console.log('  - Success:', result.success);
    console.log('  - Response length:', result.response?.length || 0);
    console.log('  - Tool calls:', result.toolCalls?.length || 0);

    return result;
  } catch (error) {
    if (error.name === 'AbortError') {
      console.log('⏹️ Request cancelled by user');
      throw new Error('Request cancelled');
    }

    console.error('❌ Error sending message to backend:', error);
    throw error;
  }
}

export function createCancellableRequest() {
  return new AbortController();
}
