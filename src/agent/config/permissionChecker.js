/**
 * Permission Checker for Agent Tools
 * Inspired by OpenCode's permission system
 * Validates tool execution against agent permissions
 */

import { agentRegistry } from './agentConfig.js';

/**
 * Permission check result
 */
export class PermissionCheckResult {
  constructor(allowed, level, reason = null) {
    this.allowed = allowed;
    this.level = level; // 'allow', 'deny', 'ask'
    this.reason = reason;
  }
  
  static allow(reason = null) {
    return new PermissionCheckResult(true, 'allow', reason);
  }
  
  static deny(reason) {
    return new PermissionCheckResult(false, 'deny', reason);
  }
  
  static ask(reason) {
    return new PermissionCheckResult(false, 'ask', reason);
  }
}

/**
 * Permission checker for agent actions
 */
export class PermissionChecker {
  /**
   * Check if agent can execute a tool
   */
  static checkToolExecution(agentName, toolName, params = {}) {
    const agent = agentRegistry.get(agentName);
    
    if (!agent) {
      return PermissionCheckResult.deny(`Agent '${agentName}' not found`);
    }
    
    // Check if tool is enabled for this agent
    if (!agentRegistry.isToolEnabled(agentName, toolName)) {
      return PermissionCheckResult.deny(
        `Tool '${toolName}' is disabled for agent '${agentName}'`
      );
    }
    
    // Check specific tool permissions
    return this.checkToolPermission(agent, toolName, params);
  }
  
  /**
   * Check permission for specific tool
   */
  static checkToolPermission(agent, toolName, params) {
    switch (toolName) {
      case 'writeFile':
      case 'createDirectory':
        return this.checkFileWritePermission(agent, params);
        
      case 'editFile':
        return this.checkFileEditPermission(agent, params);
        
      case 'deleteFile':
        return this.checkFileDeletePermission(agent, params);
        
      case 'runTerminalCommand':
        return this.checkTerminalPermission(agent, params);
        
      case 'readFile':
      case 'listDirectory':
      case 'getSymbols':
        return this.checkFileReadPermission(agent, params);
        
      default:
        // Default to allow for search and analysis tools
        return PermissionCheckResult.allow();
    }
  }
  
  /**
   * Check file write permission
   */
  static checkFileWritePermission(agent, params) {
    const level = agent.permission.fileWrite;
    
    switch (level) {
      case 'allow':
        return PermissionCheckResult.allow();
        
      case 'deny':
        return PermissionCheckResult.deny(
          `Agent '${agent.name}' is not permitted to write files`
        );
        
      case 'ask':
        return PermissionCheckResult.ask(
          `Agent '${agent.name}' wants to write to: ${params.filePath || 'file'}`
        );
    }
  }
  
  /**
   * Check file edit permission
   */
  static checkFileEditPermission(agent, params) {
    const level = agent.permission.edit;
    
    switch (level) {
      case 'allow':
        return PermissionCheckResult.allow();
        
      case 'deny':
        return PermissionCheckResult.deny(
          `Agent '${agent.name}' is not permitted to edit files`
        );
        
      case 'ask':
        return PermissionCheckResult.ask(
          `Agent '${agent.name}' wants to edit: ${params.filePath || 'file'}`
        );
    }
  }
  
  /**
   * Check file delete permission
   */
  static checkFileDeletePermission(agent, params) {
    const level = agent.permission.fileDelete;
    
    switch (level) {
      case 'allow':
        return PermissionCheckResult.allow();
        
      case 'deny':
        return PermissionCheckResult.deny(
          `Agent '${agent.name}' is not permitted to delete files`
        );
        
      case 'ask':
        return PermissionCheckResult.ask(
          `Agent '${agent.name}' wants to delete: ${params.filePath || 'file'}`
        );
    }
  }
  
  /**
   * Check terminal command permission
   */
  static checkTerminalPermission(agent, params) {
    const { command } = params;
    
    if (!command) {
      return PermissionCheckResult.deny('No command specified');
    }
    
    const level = agentRegistry.checkPermission(agent.name, 'terminal', { command });
    
    switch (level) {
      case 'allow':
        return PermissionCheckResult.allow();
        
      case 'deny':
        return PermissionCheckResult.deny(
          `Agent '${agent.name}' is not permitted to run command: ${command}`
        );
        
      case 'ask':
        return PermissionCheckResult.ask(
          `Agent '${agent.name}' wants to run: ${command}`
        );
    }
  }
  
  /**
   * Check file read permission
   */
  static checkFileReadPermission(agent, params) {
    const level = agent.permission.fileRead;
    
    switch (level) {
      case 'allow':
        return PermissionCheckResult.allow();
        
      case 'deny':
        return PermissionCheckResult.deny(
          `Agent '${agent.name}' is not permitted to read files`
        );
        
      case 'ask':
        return PermissionCheckResult.ask(
          `Agent '${agent.name}' wants to read: ${params.filePath || 'file'}`
        );
    }
  }
  
  /**
   * Wrap tool execution with permission check
   */
  static wrapToolWithPermission(toolName, originalExecute, agentName) {
    return async (params) => {
      // Check permission
      const permissionCheck = this.checkToolExecution(agentName, toolName, params);
      
      if (!permissionCheck.allowed) {
        if (permissionCheck.level === 'ask') {
          // In a real implementation, this would prompt the user
          // For now, we'll log and deny
          console.warn(`Permission required: ${permissionCheck.reason}`);
          return {
            success: false,
            error: `Permission denied: ${permissionCheck.reason}`,
            requiresPermission: true,
            permissionReason: permissionCheck.reason,
          };
        }
        
        return {
          success: false,
          error: permissionCheck.reason,
          permissionDenied: true,
        };
      }
      
      // Permission granted, execute tool
      try {
        const result = await originalExecute(params);
        return result;
      } catch (error) {
        return {
          success: false,
          error: error.message,
        };
      }
    };
  }
}

/**
 * Create permission-aware tool wrapper
 */
export function createPermissionAwareTool(tool, agentName) {
  return {
    ...tool,
    execute: PermissionChecker.wrapToolWithPermission(
      tool.name || 'unknown',
      tool.execute,
      agentName
    ),
  };
}

export default PermissionChecker;
