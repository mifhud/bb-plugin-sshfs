# SSH FS for BB

Mount remote directories over SSH and browse, open, edit, and save files on a
remote server over SFTP — the vscode-sshfs workflow, inside BB. One
connection per mount is reused across the UI and the `bb sshfs` CLI, and idle
connections close themselves.

## Quick start

```sh
npm ci
npm run build
bb plugin install .
```

## 1. Add a config

```sh
bb plugin config sshfs set configs '[{"name":"prod","group":"SIT","host":"10.0.0.5","user":"deploy","root":"/srv/app"}]'
```

`host` is the host only — the SSH username lives in its own `user` field.
Optional fields: `group` (the sidebar section the connection is listed under;
defaults to `Default`), `port`, `root` (default `/`; `~/path` expands to the
remote home), and `keyPath`. Names are free-form labels (spaces and uppercase
are fine). Manage configs from the **SSH FS** page (add/edit/delete + connect)
or edit the `configs` setting directly in the plugin settings UI. Connections
with the same `group` are shown together under a collapsible group header in
the sidebar. Groups start collapsed, and the sidebar remembers each group's
expanded/collapsed state across navigation and reloads.

## 2. Authenticate

Auth order: `keyPath` (with optional `passphrase`) → `password` → `ssh-agent`
(`$SSH_AUTH_SOCK`, the vscode-sshfs default). Secrets live server-side in a
secret setting, never on the wire to the UI — the config dialog saves a
password (or clears one) through a dedicated RPC, and the CLI does the same:

```sh
bb plugin config sshfs set secrets '{"prod":{"password":"…","passphrase":"…"}}'
```

## 3. Export and import configs

The **SSH FS** page's mounts header has **Export** and **Import** buttons
(next to **Add**). Export downloads `sshfs-connections.json`; Import accepts
that file (or pasted JSON) and merges it in — configs with the same name are
replaced, new ones are added.

> [!WARNING]
> The export file contains **plaintext passwords and key passphrases**
>(`"secrets"` inside each config row). Treat it like a credentials file:
share it only through a secure channel and delete it when done.

The file is a JSON envelope:

```json
{
  "version": 1,
  "configs": [
    { "name": "prod", "host": "10.0.0.5", "user": "deploy", "root": "/srv/app",
      "secrets": { "password": "…", "passphrase": "…" } }
  ]
}
```

The CLI covers the same feature headlessly:

```sh
bb sshfs export                 # print the config JSON incl. secrets (or: > sshfs-connections.json)
bb sshfs import sshfs-connections.json   # merge; same names replace
bb sshfs import -               # read the JSON from stdin
```

`bb sshfs list --json` output is accepted as an import too.

## 4. Browse and edit

- Open **SSH FS** in the sidebar, click **Connect** on a mount, and browse the
  remote tree with breadcrumbs: the **>** chevron expands/collapses a folder
  in place, clicking the folder row navigates into it, and files open in an
  editor tab. Click the **Name** / **Size** / **Last modified** headers to
  sort the listing. Connected mounts appear as tabs at the top of the browser
  so you can jump from server to server; the mounts panel (list) can be hidden
  with the
  panel button, resized by dragging its edge, and reopened from the `Mounts`
  button in the browser area.
- The address bar doubles as breadcrumb and path input: click it (or the
  empty space after the crumbs) and it becomes a text field, Explorer-style.
  Type a root-relative path (`src/app`) or the full remote path
  (`/srv/app/src/app`, `~/code/src/app`) — the mount root prefix is stripped
  automatically. Duplicate slashes and `.` segments collapse; `..`, `\`, and
  NUL bytes are refused before any RPC. **Enter** (or **Go**) jumps there,
  **Escape** or clicking away cancels. The bar mirrors the current directory
  whenever you navigate by crumb or row.
- The plug button on a mount row (or `bb sshfs test <name>`) verifies the
  connection end-to-end: SSH auth, SFTP channel, and root resolution — the
  connection is closed again unless it was already open.
- The editor loads the file over SFTP, tracks unsaved changes, and saves back
  with **Save** or Ctrl/Cmd+S. Switching tabs or leaving the panel keeps your
  unsaved edits — they are restored when you return; reopening a file that
  still has an unsaved draft asks **Keep draft / Discard / Cancel**. Binary
  files and files over 4 MiB are refused with a clear message. The editor is
  built on CodeMirror 6, with syntax highlighting for every language in
  `@codemirror/language-data` (resolved from the remote filename) and BB's
  active code theme. Its built-in find/replace panel opens with
  **Ctrl/Cmd+F** (or **Ctrl/Cmd+H**) and provides match case, whole word,
  regex, next/previous, replace, and replace all.
- **New file** and **New folder** live in the right-click context menu (on a
  row or on empty space); rename and delete stay as row actions. The filter
  box hides files and folders whose name doesn't contain the typed text;
  inside an expanded folder, a matching item keeps its ancestor folder visible
  so the hit is reachable.
- **Download file** / **Download folder** are in the same right-click menu
  (right-click a row for that item, or empty space for the current folder).
  A confirmation dialog appears first, then the download streams over the
  plugin's HTTP route — files as-is, folders as a ZIP archive built on the
  fly. Right-clicking a row also offers **Copy Relative Path** and **Copy
  Path**, and menu items are ordered by priority with no separator lines.
  Symlinks, special files, and entries the SSH user cannot read are
  skipped, so one bad file cannot abort the archive. Nothing is buffered in
  memory, so large files and folders work; the SSH connection stays open
  until the transfer ends.
- **Upload file** sits next to the create tools in the right-click menu and
  accepts several files at once. Picks go into the right-clicked folder (a file
  row targets its parent; empty space targets the current folder). Files stream
  to the plugin's HTTP route in 512 KiB chunks, so large uploads are not
  buffered in memory. The left sidebar's collapsible **Upload Status** section
  shows each upload's progress, byte count, and status, with a per-file cancel
  button, cancel all, and a trash icon that clears finished entries (after
  confirmation); the browser
  refreshes when the queue drains. Existing same-named files are replaced.
- The CLI covers the same surface headlessly:

```sh
bb sshfs list                 # configs + connection state
bb sshfs export                 # configs + secrets as JSON (stdout)
bb sshfs import file.json     # merge configs from an exported file (secrets included)
bb sshfs connect prod         # open the SSH connection
bb sshfs test prod            # verify auth + SFTP + root, then close
bb sshfs ls prod src          # list (root-relative)
bb sshfs cat prod src/app.ts  # print a text file
bb sshfs write prod src/app.ts --content "…"   # overwrite a file
bb sshfs mkdir prod src/new
bb sshfs mv prod a.txt b.txt
bb sshfs rm prod old-dir      # recursive
bb sshfs disconnect prod
```

## Constraints

- All paths are relative to the mount root; traversal outside it is refused
  before any connection is attempted.
- Reads are capped at 4 MiB and text-only (binary detection via NUL bytes /
  invalid UTF-8); text writes at 2 MiB. Browser uploads are chunked instead and
  are not subject to those caps (each chunk is capped at 512 KiB).
- Connections idle-close after `idleTimeoutSeconds` (default 60 s; 0 keeps
  them open) and reconnect on the next operation.
- SSH keepalives (`keepaliveInterval` 15 s, `keepaliveCountMax` 3) detect a
  dropped transport (Wi-Fi drop, NAT timeout) in about 45 s. A dead transport
  marks the mount disconnected immediately, publishes that state to the page,
  and is auto-reconnected from its remembered session; when the browser comes
  back online the page retries dropped mounts instead of requiring a manual
  disconnect/reconnect. A failed operation on a stale socket also invalidates
  the mount, so the next call reconnects. Both the loss and the recovery are
  announced with toasts (`Connection to X lost — reconnecting…` then
  `Reconnected X`); manually disconnecting does not raise the loss toast.
- Tmux sessions live on the machine running bb, and their pane runs `ssh`. The
  pane uses `ServerAliveInterval`/`TCPKeepAlive`, so a dropped connection
  (network glitch) is detected in ~45 s; `remain-on-exit` keeps the session
  alive as a dead pane. A dropped session shows **ssh down** with a
  **Reconnect** button that respawns the pane's `ssh` in place, without
  recreating the session, and a toast announces the drop while the tmux list is
  being polled. Sessions are tagged with the owning mount (`@sshfs-mount`), so
  each mount's terminal list shows only its own; sessions created before
  tagging still appear under the mount whose default session name they carry,
  and sessions started by hand in tmux belong to no mount. Renaming a config
  does not retag its sessions.
- The page remembers each mount's session: the last directory browsed is
  restored when you come back or switch tabs, and a mount that was connected
  recently is auto-reconnected silently on return instead of forcing a manual
  connect. How long a session is remembered is `sessionRememberSeconds`
  (default 600 s; 0 = never auto-reconnect). Once a disconnected mount's
  window has elapsed, its remembered directory is forgotten, so the next
  connect lands on the mount root again. Manual disconnects always end the
  session but keep the remembered directory; returning after disconnecting
  everything shows the neutral hint, never a connection prompt.
- `~` roots need a POSIX remote shell (`$HOME` via `exec`); plain absolute
  roots never do.
- vscode-sshfs extras (PuTTY sessions, hop/proxy, SFTP-sudo, remote terminals,
  shell tasks) are not implemented; keep the SFTP root and auth simple.

## Development

```sh
npm test                      # unit + harness + in-process SSH smoke tests
npm run build                 # bb plugin build
```

The smoke tests run a real ssh2 `Server` over loopback (no sshd needed) and
exercise the full client stack: connection, browse, open, edit/save, rename,
delete, `~` expansion, and the size cap.