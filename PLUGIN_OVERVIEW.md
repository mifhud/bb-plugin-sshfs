# SSH FS

Mount remote directories over SSH (SFTP) in BB — the vscode-sshfs workflow:
browse, open, edit, and save files on a remote server as if they were local.

## What you get

- **Configs** stored in the plugin's `configs` setting (JSON): free-form
  `name`, optional `group` (user-chosen sidebar section), `host` (host only —
  the username has its own field), optional `user`, `port`, `root` (the mounted
  directory, `~`-aware), and `keyPath`.
  Managed from the SSH FS page or `bb plugin config sshfs set configs '…'`.
- **Secrets** (passwords/passphrases) in a secret setting, server-only, keyed
  by config name; the config dialog sets/clears a password through a dedicated
  RPC (`secrets_set`) that never returns the value. Auth order: key →
  password → ssh-agent.
- **SSH FS page** (sidebar → SSH FS): mount list grouped under collapsible
  headers that start collapsed and remember their state across navigation,
  with live connection state,
  and a breadcrumb file browser over SFTP — dirs navigate, files open in an
  editor tab, with new file / new folder / rename / delete, a confirmation
  dialog, streamed file + folder (ZIP) downloads, and multi-file uploads from
  the context menu whose progress lives in a collapsible **Upload Status**
  section (per-file cancel). A
  **address bar** combines breadcrumbs and a path input: click it to type a
  directory (root-relative or full remote path; the mount root is stripped,
  and `..`/`\` are refused before any RPC), Enter/Go jumps there.
  Export/Import buttons (next to Add) move configs between installs as a
  JSON file — saved passwords and key passphrases travel inside the file,
  so treat exports like credentials files.
- **Remote file editor**: loads over RPC+SFTP in CodeMirror 6, tracks unsaved
  changes, saves back with Save or Ctrl/Cmd+S; syntax highlighting covers
  every language in `@codemirror/language-data`, and find/replace uses the
  built-in panel. Binary and oversized (> 4 MiB) files are refused with an
  explanation.
- **`bb sshfs` CLI**: `list`, `connect`, `disconnect`, `ls`, `cat`, `write`,
  `mkdir`, `rm`, `mv`, plus `export` (configs + secrets as JSON to stdout or a file)
  and `import <file|->` (merge, same names replace) — the same connection
  pool as the UI.
- **Connection reuse + idle close**: one SSH connection per config shared
  across UI and CLI; idle connections close after `idleTimeoutSeconds`
  (default 60 s) and reconnect on the next operation.
- **Dead-connection recovery**: SSH keepalives (15 s × 3) detect a dropped
  transport in ~45 s; the mount is marked disconnected (state published to the
  UI) instead of reading as connected, and the page auto-reconnects from its
  remembered session. Regaining network retries dropped mounts; a failed
  operation on a stale socket invalidates the mount so the next call
  reconnects. Loss and recovery are announced with toasts, while a manual
  disconnect stays quiet.
- **Tmux sessions with self-healing ssh**: local tmux sessions run `ssh` in
  their pane with fast dead-connection detection (`ServerAliveInterval` +
  `TCPKeepAlive`). `remain-on-exit` keeps the session alive when ssh drops, and
  the page marks it **ssh down** with a one-click **Reconnect** that respawns
  the pane's ssh without recreating the session (a toast announces the drop).

## How it works

The server keeps a per-mount connection pool (`lib/sftp.ts`, `ssh2`). Every
RPC/CLI call resolves the config and secrets, opens or reuses the mount's
connection, runs the SFTP operation root-confined (traversal is refused before
connecting), and releases the lease. Read/write go through a size cap and
binary detection; directory deletes are recursive; `~` roots expand via a
remote `$HOME` over the exec channel. The frontend talks to the server only
through the typed RPC contract (`contract.ts`), refreshing on
`sshfs-changed` realtime signals so CLI actions update open pages.

## Requirements

BB 0.47 or later (SDK 0.6.80), Node 22 (for `Promise.withResolvers`), an SSH
server reachable from the BB server machine, and either an ssh-agent, a
password secret, or a key path. SFTP must be enabled on the remote (the
default OpenSSH setup). No external service or account required.

## Not implemented (vscode-sshfs extras)

PuTTY session configs, hop/proxy chains, SFTP-sudo (root escalation), remote
terminals, and ssh-shell tasks. Keep the SFTP root and auth simple; the four
core behaviors — SSH connection, remote browsing, file open/edit/save over
SFTP — are complete and covered by unit, harness, frontend, and real-transport
smoke tests.