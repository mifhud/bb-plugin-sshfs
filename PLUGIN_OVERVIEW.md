SSH FS adds a mounts page and a remote file editor to BB. A config is a saved SSH connection with its own root directory, listed in the sidebar under a group you choose; connecting opens a breadcrumb file browser over SFTP.

## What you get

- **Configs** in the plugin's `configs` setting (JSON): free-form `name`, optional `group`, host-only `host`, `user`, `port`, `root` (`~`-aware), and `keyPath`. Manage them from the SSH FS page or with `bb plugin config sshfs set configs '…'`.
- **Secrets** (password or key passphrase) in a server-only secret setting keyed by config name. The config dialog sends one through a dedicated RPC that never returns the value. Auth order: key, password, ssh-agent.
- **Mount list** grouped under collapsible headers that start collapsed and remember their state, with live connection state and Connect, Test, Edit, and Delete actions. Export and Import move configs between installs as JSON; exports include secrets, so treat them like credential files.
- **File browser**: breadcrumbs plus a path box for jumping to a root-relative or full remote path; a row opens its file in the editor, the chevron expands a folder in place, and the Name, Size, and Last modified headers sort.
- **File operations**: new file, new folder, rename, delete (with an optional confirmation setting), multi-file upload with a cancelable Upload Status section, streamed file downloads, and folder downloads as a ZIP built on the fly.
- **Remote editor**: loads over SFTP into CodeMirror 6, tracks unsaved changes, and saves with Save or Ctrl/Cmd+S. Syntax highlighting covers the languages in `@codemirror/language-data`; find and replace uses the built-in panel. Binary files and files over 4 MiB are refused with an explanation.
- **`bb sshfs` CLI**: `list`, `connect`, `disconnect`, `test`, `ls`, `cat`, `write`, `mkdir`, `rm`, `mv`, `export`, and `import` use the same connection pool as the UI, so agent actions refresh open pages through the `sshfs-changed` signal.
- **Connection handling**: one SSH connection per config is shared by the UI and CLI. Idle connections close after `idleTimeoutSeconds` (60 by default). Keepalives detect a dropped transport in about 45 seconds; the mount is marked disconnected, the page retries it, and the next operation reconnects. Loss and recovery raise toasts; a manual disconnect stays quiet.

## How it works

The server keeps a per-mount connection pool in `lib/sftp.ts` using `ssh2`. Each RPC or CLI call resolves the config and secret, opens or reuses the mount, runs the SFTP operation confined to the mount root, and releases the lease. Traversal outside the root is refused before connecting. Reads are capped at 4 MiB of text, text writes at 2 MiB, and browser uploads stream in 512 KiB chunks. The frontend talks to the server only through the typed RPC contract in `contract.ts`.

## Requirements

BB 0.47 or later (SDK 0.6.80), Node 22, an SSH server reachable from the BB server machine, and an ssh-agent, password secret, or key path. SFTP must be enabled on the remote; the default OpenSSH setup has it. No external service or account is required.

## Not implemented

PuTTY sessions, hop or proxy chains, and SFTP-sudo. The core workflow — connect, browse, open, edit, and save over SFTP — is complete.
