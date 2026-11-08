// tmux session helpers used by the SSH FS tmux feature.
//
// Tmux sessions live on the machine running bb (locally), not on the remote
// SSH host. `tmux list-sessions` / `new-session` / `kill-session` are run
// through `tmux` on the local machine, so `tmux ls` and `tmux attach -t
// <name>` outside bb show and reach the same sessions listed in the SSH FS
// page. Inside a tmux tab, the pane runs `ssh` to the mount's host.
/** One tmux session as reported by `tmux list-sessions`. */
export interface TmuxSession {
  /** Unique session name on the host. */
  name: string;
  /** Number of windows in the session. */
  windows: number;
  /** Whether a client is currently attached to the session. */
  attached: boolean;
  /** Creation time in ms since epoch, or null when unparseable. */
  createdAt: number | null;
  /** True when the pane's foreground process is still `ssh` (connected to the mount's host). */
  ssh: boolean;
}

/** Result of running one command over SSH. */
export interface TmuxExecResult {
  stdout: string;
  stderr: string;
  /** Exit code of the command, or null when unavailable. */
  code: number | null;
}

/** Derive a tmux session name from a mount's `host` field. */
export function tmuxSessionNameForHost(host: string): string {
  const name = host.trim().replace(/[.:]+/g, "_").replace(/\s+/g, "_");
  return name.length > 0 ? name : "sshfs";
}

/** Single-quote a value for safe interpolation into a shell command line. */
export function shellQuote(value: string): string {
  return `'${value.replace(/'/g, "'\\''")}'`;
}

/**
 * Parse `tmux list-sessions -F '#{session_name}:#{session_windows}:#{session_attached}:#{session_created}'`
 * output, augmented with `tmux list-panes -a -F
 * '#{session_name}:#{pane_current_command}:#{pane_dead}'` when given.
 * Returns an empty list when there is no tmux server (the common first-use
 * case on a host). Throws on genuine command errors.
 *
 * A session is marked `ssh: true` when any of its panes is alive and its
 * foreground command is `ssh` — the state `tmux_create` leaves behind, and
 * the only sessions the "chat about this host" action offers.
 */
export function parseTmuxList(result: TmuxExecResult, panes?: TmuxExecResult): TmuxSession[] {
  const { code, stdout, stderr } = result;
  if (code !== 0) {
    const message = (stderr ?? "").trim();
    if (message === "") return [];
    const low = message.toLowerCase();
    if (/no server running|error connecting to|no sessions?|no tmux server/.test(low)) {
      return [];
    }
    if (/command not found|not found/.test(low)) {
      throw new Error(`tmux is not installed on this host`);
    }
    throw new Error(`tmux list-sessions failed (exit ${code}): ${message}`);
  }

  const sshSessions = parseSshPanes(panes);
  const sessions: TmuxSession[] = [];
  for (const line of stdout.split("\n")) {
    if (line === "") continue;
    const [name, windowsRaw, attachedRaw, createdRaw] = line.split(":");
    if (!name) continue;
    const windows = Number(windowsRaw);
    const created = createdRaw === undefined ? null : Number(createdRaw) * 1000;
    sessions.push({
      name,
      windows: Number.isFinite(windows) ? windows : 0,
      attached: attachedRaw === "1",
      createdAt: Number.isFinite(created) ? created : null,
      ssh: sshSessions.has(name),
    });
  }
  return sessions;
}

/** Session names with at least one live pane whose foreground command is `ssh`. */
function parseSshPanes(result: TmuxExecResult | undefined): Set<string> {
  const names = new Set<string>();
  if (result === undefined || result.code !== 0) return names;
  for (const line of result.stdout.split("\n")) {
    if (line === "") continue;
    const [name, command, dead] = line.split(":");
    if (!name || command === undefined) continue;
    if (dead === "1") continue;
    if (command === "ssh") names.add(name);
  }
  return names;
}

/**
 * Whether a failed tmux command means "the session/server is already gone"
 * (not a genuine error). Used to make delete idempotent: a manually closed
 * session or a stopped tmux server reads as "already deleted", not a failure.
 */
const TMUX_GONE_RE = /no server running|error connecting to|can't find session|no sessions?|no such session|session not found/i;

export function isTmuxSessionGone(result: TmuxExecResult): boolean {
  return result.code !== 0 && TMUX_GONE_RE.test(result.stderr ?? "");
}

export interface TmuxChatTarget {
  /** The mount's config name (the SSH host this tmux session connects to). */
  mount: string;
  /** SSH user (empty when the mount has none). */
  user: string;
  /** SSH host. */
  host: string;
  /** SSH port (undefined when the mount has none). */
  port?: number;
  /** The local tmux session already running `ssh` to the host. */
  session: string;
}

/**
 * Build the prompt that starts a BB thread which talks to an SSH host through
 * an existing local tmux session (the ssh-remote-tmux workflow). The agent is
 * told to run commands in the session, not to open a second connection, and
 * to confirm destructive commands before executing them.
 */
export function buildTmuxChatPrompt(target: TmuxChatTarget): string {
  const remote = target.user ? `${target.user}@${target.host}` : target.host;
  const portSuffix = target.port === undefined ? "" : `:${target.port}`;
  return [
    `Talk to the SSH host ${remote}${portSuffix} (mount "${target.mount}") through the existing local tmux session "${target.session}". Do NOT open a new SSH connection; drive the session with tmux:`,
    `- Read output:  tmux capture-pane -p -t ${shellQuote(target.session)} -S -60`,
    `- Send a command:  tmux send-keys -t ${shellQuote(target.session)} -l <command>`,
    `  then  tmux send-keys -t ${shellQuote(target.session)} Enter`,
    `  then poll capture-pane until the shell prompt returns, and report the output.`,
    ``,
    `If the ssh-remote-tmux skill is available, load it and follow its workflow instead. Confirm any destructive or state-changing command with me before running it in the session.`,
  ].join("\n");
}
