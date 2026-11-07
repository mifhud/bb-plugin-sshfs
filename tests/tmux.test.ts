// Unit tests for lib/tmux.ts and lib/tmux-server.ts probe helpers: no SSH,
// no tmux binary needed.
import { describe, expect, it } from "vitest";
import {
  isTmuxSessionGone,
  parseTmuxList,
  shellQuote,
  tmuxSessionNameForHost,
  type TmuxExecResult,
} from "../lib/tmux";
import {
  connectProbeReady,
  createConnectProbe,
  removeConnectProbe,
} from "../lib/tmux-server";
import { execFileSync } from "node:child_process";
import { existsSync, statSync } from "node:fs";

const exec = (result: Partial<TmuxExecResult>): TmuxExecResult => ({
  stdout: "",
  stderr: "",
  code: 0,
  ...result,
});

describe("tmuxSessionNameForHost", () => {
  it("replaces dots with underscores", () => {
    expect(tmuxSessionNameForHost("db.prod.example")).toBe("db_prod_example");
    expect(tmuxSessionNameForHost("10.0.0.5")).toBe("10_0_0_5");
  });
  it("also replaces colons and trims whitespace", () => {
    expect(tmuxSessionNameForHost("::1")).toBe("_1");
    expect(tmuxSessionNameForHost("  my-host  ")).toBe("my-host");
  });
  it("falls back to sshfs for an empty host", () => {
    expect(tmuxSessionNameForHost("")).toBe("sshfs");
    expect(tmuxSessionNameForHost("   ")).toBe("sshfs");
  });
});

describe("shellQuote", () => {
  it("wraps plain names in single quotes", () => {
    expect(shellQuote("prod")).toBe("'prod'");
  });
  it("escapes embedded single quotes", () => {
    expect(shellQuote("it's fine")).toBe("'it'\\''s fine'");
  });
});

describe("parseTmuxList", () => {
  it("parses multiple sessions", () => {
    const result = parseTmuxList(
      exec({
        stdout: "prod:3:1:1700000000\nstage:1:0:1700000005\n",
      }),
    );
    expect(result).toEqual([
      { name: "prod", windows: 3, attached: true, createdAt: 1700000000000 },
      { name: "stage", windows: 1, attached: false, createdAt: 1700000005000 },
    ]);
  });
  it("returns an empty list when there is no tmux server", () => {
    expect(
      parseTmuxList(exec({ code: 1, stderr: "no server running on /tmp/tmux-1000/default" })),
    ).toEqual([]);
    expect(
      parseTmuxList(exec({ code: 1, stderr: "error connecting to /tmp/tmux-1000/default: No such file" })),
    ).toEqual([]);
    expect(parseTmuxList(exec({ code: 1, stdout: "", stderr: "" }))).toEqual([]);
  });
  it("throws when tmux is missing", () => {
    expect(() =>
      parseTmuxList(exec({ code: 127, stderr: "bash: tmux: command not found" })),
    ).toThrow(/tmux is not installed/);
  });
  it("throws on genuine tmux errors", () => {
    expect(() =>
      parseTmuxList(exec({ code: 1, stderr: "ambiguous session: foo" })),
    ).toThrow(/ambiguous session/);
  });
});

describe("isTmuxSessionGone", () => {
  it("returns true for no-server-running and can't-find-session errors", () => {
    expect(isTmuxSessionGone({ code: 1, stdout: "", stderr: "no server running on /tmp/tmux-1000/default" })).toBe(true);
    expect(isTmuxSessionGone({ code: 1, stdout: "", stderr: "can't find session: foo" })).toBe(true);
    expect(isTmuxSessionGone({ code: 1, stdout: "", stderr: "no sessions" })).toBe(true);
    expect(isTmuxSessionGone({ code: 1, stdout: "", stderr: "no such session" })).toBe(true);
  });
  it("returns false for genuine tmux errors and successful runs", () => {
    expect(isTmuxSessionGone({ code: 0, stdout: "", stderr: "" })).toBe(false);
    expect(isTmuxSessionGone({ code: 1, stdout: "", stderr: "ambiguous session: foo" })).toBe(false);
    expect(isTmuxSessionGone({ code: 1, stdout: "", stderr: "some other error" })).toBe(false);
  });
});

describe("createConnectProbe", () => {
  it("creates a 0700 directory and an askpass that prints the secret", () => {
    const probe = createConnectProbe("p@ss'word");
    try {
      expect(statSync(probe.dir).mode & 0o777).toBe(0o700);
      expect(statSync(probe.askpass!).mode & 0o777).toBe(0o700);
      expect(connectProbeReady(probe)).toBe(false);
      const out = execFileSync(probe.askpass!, { encoding: "utf8" });
      expect(out).toBe("p@ss'word\n");
    } finally {
      removeConnectProbe(probe);
    }
    expect(existsSync(probe.dir)).toBe(false);
  });
  it("writes no askpass when there is no secret", () => {
    const probe = createConnectProbe(undefined);
    try {
      expect(probe.askpass).toBeUndefined();
      expect(connectProbeReady(probe)).toBe(false);
    } finally {
      removeConnectProbe(probe);
    }
    expect(existsSync(probe.dir)).toBe(false);
  });
  it("connectProbeReady turns true once the marker is touched", () => {
    const probe = createConnectProbe("x");
    try {
      expect(connectProbeReady(probe)).toBe(false);
      execFileSync("touch", [probe.marker]);
      expect(connectProbeReady(probe)).toBe(true);
    } finally {
      removeConnectProbe(probe);
    }
  });
});
