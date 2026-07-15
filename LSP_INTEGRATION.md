# Language Server Integration Spec

## Scope

This document defines the integration of existing Language Server Protocol servers into the AIRIS editor. It is focused on editor-to-LSP connectivity, lifecycle, security controls, and auditability.

This spec uses Microsoft's implementors registry as the source for known language servers.

## Target Architecture

```text
Custom IDE
|- Editor Core
|- LSP Client
|- Language Server Manager
|- Component Installer
|- Diagnostics UI
|- Completion UI
|- Hover / Definition UI
`- Audit + Inventory Layer
```

## 1. Supported Servers

Initial allowlist:

```json
{
  "python": {
    "server": "pyright",
    "command": "pyright-langserver",
    "args": ["--stdio"],
    "languageId": "python"
  },
  "typescript": {
    "server": "typescript-language-server",
    "command": "typescript-language-server",
    "args": ["--stdio"],
    "languageId": "typescript"
  },
  "javascript": {
    "server": "typescript-language-server",
    "command": "typescript-language-server",
    "args": ["--stdio"],
    "languageId": "javascript"
  },
  "go": {
    "server": "gopls",
    "command": "gopls",
    "args": [],
    "languageId": "go"
  },
  "rust": {
    "server": "rust-analyzer",
    "command": "rust-analyzer",
    "args": [],
    "languageId": "rust"
  },
  "gdscript": {
    "server": "godot",
    "command": "godot",
    "args": ["--headless", "--lsp"],
    "languageId": "gdscript"
  },
  "cpp": {
    "server": "clangd",
    "command": "clangd",
    "args": ["--background-index"],
    "languageId": "cpp"
  }
}
```

Notes:

- Only allowlisted servers are installable or runnable.
- Server versions are pinned.
- Any server outside allowlist is blocked by policy.

## 2. Server Lifecycle

```text
Open file
-> Detect language
-> Check if server is installed
-> Install if missing
-> Verify checksum/signature
-> Start server process
-> Send initialize
-> Sync document
-> Render diagnostics/completions
-> Stop server when project closes
```

Lifecycle requirements:

- One server process per language per workspace.
- Reuse running process for subsequent files of the same language.
- Shutdown via shutdown and exit messages before hard kill fallback.

## 3. Required LSP Client Methods

The client must support at least the following requests and notifications:

```text
initialize
initialized
shutdown
exit
textDocument/didOpen
textDocument/didChange
textDocument/didSave
textDocument/didClose
textDocument/completion
textDocument/hover
textDocument/definition
textDocument/references
textDocument/rename
textDocument/formatting
textDocument/publishDiagnostics
workspace/didChangeConfiguration
workspace/didChangeWatchedFiles
```

## 4. Component Storage

Default machine-level storage locations:

```text
Windows:
%ProgramData%\YourIDE\language-servers\

macOS:
/Library/Application Support/YourIDE/language-servers/

Linux:
/var/lib/youride/language-servers/
```

Each installed server must have a manifest:

```json
{
  "id": "pyright",
  "language": "python",
  "version": "1.1.405",
  "command": "pyright-langserver",
  "sha256": "abc123",
  "source": "approved-registry",
  "installed_at": "2026-06-11T12:00:00Z",
  "signature_verified": true
}
```

## 5. SOC 2-Friendly Controls

For each language server:

- Use allowlisted servers only.
- Pin versions.
- Verify checksum and signature before execution.
- Run as non-admin child process.
- Log install, update, and remove events.
- Maintain component inventory.
- Remove server artifacts on full uninstall.
- Never auto-run unknown workspace binaries.

## 6. Audit Events

Required audit event names:

```text
language_server_install_requested
language_server_installed
language_server_install_failed
language_server_signature_verified
language_server_signature_failed
language_server_started
language_server_stopped
language_server_updated
language_server_removed
```

Minimum event fields:

- event_name
- occurred_at
- actor_type
- language
- server_id
- server_version
- sha256
- workspace_id
- outcome

## 7. Database Tables

```sql
create table language_servers (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  language text not null,
  version text not null,
  source_url text not null,
  sha256 text not null,
  signature_required boolean not null default true,
  enabled boolean not null default true,
  created_at timestamptz not null default now()
);

create table device_language_servers (
  id uuid primary key default gen_random_uuid(),
  device_id uuid not null,
  language_server_name text not null,
  version text not null,
  sha256 text not null,
  installed_at timestamptz not null default now(),
  last_started_at timestamptz,
  status text not null
);
```

Recommended indexes:

```sql
create index idx_language_servers_language_enabled
  on language_servers(language, enabled);

create index idx_device_language_servers_device_status
  on device_language_servers(device_id, status);
```

## 8. Non-Goals

This spec explicitly excludes:

- Copilot.
- AI chat.
- Extension marketplace.
- Prompt context engine.
- Model providers.

This specification only covers connecting the editor to existing LSP language servers.

## Contributing to This Document

To improve this specification:

- Keep server examples aligned with the current allowlist and runtime behavior
- Prefer security- and lifecycle-focused edits over implementation detail drift
- Open a pull request with a short summary of what changed and why
