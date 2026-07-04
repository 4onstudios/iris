---
name: dev-server
description: Launch and manage development servers with automatic reloading, port management, and service orchestration.
---

# Dev Server Skill

Start and manage development environments efficiently.

## Capabilities

- **Server Startup**: Launch dev servers with proper configuration
- **Port Management**: Handle port conflicts and allocation
- **Auto-reload**: Enable hot module replacement (HMR)
- **Service Orchestration**: Manage multiple services
- **Process Monitoring**: Track server status

## When to Use

Use this skill when the user asks to:

- "Start the development server"
- "Run the dev environment"
- "Start both frontend and backend"
- "Set up a local dev server on port 8080"
- "Start the app with hot reload"

## Configuration

Development servers typically need:

- **Port**: Usually 3000, 5173, 8080, etc.
- **Environment Variables**: .env configuration
- **Build Tools**: Vite, Webpack, Create React App
- **Hot Reload**: HMR/Fast Refresh enabled
- **Source Maps**: For debugging

## Workflow

1. Determine project type (React, Next.js, Vue, Node.js)
2. Check for existing dev scripts in package.json
3. Start dev server with appropriate command
4. Wait for server to be ready
5. Display server URL and port
6. Monitor for errors
7. Keep server running for development

## Server Types

- **Frontend**: React, Vue, Next.js, Angular dev servers
- **Backend**: Node.js, Python, Java dev servers
- **Full-stack**: Multiple services coordinated
- **Static**: Simple HTTP servers

## Best Practices

- Use hot reload when available
- Enable source maps for debugging
- Display clear startup messages
- Handle port conflicts gracefully
- Clean up resources on shutdown
- Show performance metrics
