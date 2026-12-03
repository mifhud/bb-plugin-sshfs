// Remote file editor tab: load a mounted file over RPC, edit in CodeMirror,
// save back over SFTP. Ctrl/Cmd+S saves; unsaved changes are tracked and never
// discarded silently. CodeMirror's built-in find/replace panel handles
// Ctrl/Cmd+F (and Ctrl/Cmd+H opens it with the replace row), with all languages
// from @codemirror/language-data resolved from the remote filename.
import { useCallback, useEffect, useState } from "react";
import { experimental_useCodeTheme, useRpc } from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import type { rpcContract } from "../server";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { ConfirmDialog } from "./confirm-dialog";
import { RemoteCodeEditor } from "./code-editor";
import { EditorToolbar, type SaveIndicator } from "./editor-toolbar";
import { clearDirtyDraft, getDirtyDraft, setDirtyDraft } from "./draft-store";
import { errorMessage, formatBytes, parseMountPath } from "./utils";

export function RemoteFileEditor({
  subPath,
  params,
}: {
  subPath: string;
  params: unknown;
}) {
  const rpc = useRpc<typeof rpcContract>();
  const codeTheme = experimental_useCodeTheme();
  const target = parseMountPath(params);

  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [file, setFile] = useState<{
    content: string;
    size: number;
    mtimeMs: number | null;
    isBinary: boolean;
  } | null>(null);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  const load = useCallback(async () => {
    if (target === null) return;
    setState("loading");
    setError(null);
    try {
      const result = await rpc.call("fs_read", { mount: target.mount, path: target.path });
      setFile(result);
      setSaveFailed(false);
      const stored = getDirtyDraft(target.mount, target.path);
      if (stored !== undefined && stored.content !== result.content) {
        // A remounted tab keeps its unsaved edit; the fetched copy is the
        // saved baseline it diffs against.
        setDraft(stored.content);
      } else {
        setDraft(result.content);
        if (stored !== undefined) clearDirtyDraft(target.mount, target.path);
      }
      setState("ready");
    } catch (cause) {
      setError(errorMessage(cause));
      setState("error");
    }
  }, [rpc, target?.mount, target?.path]);

  useEffect(() => {
    void load();
  }, [load]);

  if (target === null) {
    return (
      <div className="flex h-full items-center justify-center p-6">
        <div className="w-full max-w-sm space-y-2 rounded-lg border border-dashed border-border p-6 text-center">
          <Icon name="EditFile" className="mx-auto size-6 text-muted-foreground" />
          <p className="text-sm text-muted-foreground">
            Open a remote file from the SSH FS browser (or from{" "}
            <code>/plugins/sshfs/mounts</code>) to edit it here.
          </p>
          {subPath === "" ? null : (
            <p className="font-mono text-xs text-muted-foreground">{subPath}</p>
          )}
        </div>
      </div>
    );
  }

  const dirty = file !== null && draft !== file.content;

  const applyDraft = (value: string) => {
    setSaveFailed(false);
    setDraft(value);
    if (file !== null && value !== file.content) {
      setDirtyDraft({ mount: target.mount, path: target.path, content: value });
    } else if (file !== null) {
      clearDirtyDraft(target.mount, target.path);
    }
  };

  const save = async () => {
    if (!dirty || saving || file === null) return;
    setSaving(true);
    setSaveFailed(false);
    try {
      await rpc.call("fs_write", {
        mount: target.mount,
        path: target.path,
        content: draft,
      });
      setFile({ ...file, content: draft, size: new TextEncoder().encode(draft).byteLength });
      clearDirtyDraft(target.mount, target.path);
      toast.success("Saved");
    } catch (cause) {
      setSaveFailed(true);
      toast.error(errorMessage(cause));
    } finally {
      setSaving(false);
    }
  };

  const reload = () => {
    if (dirty) {
      setConfirmDiscard(true);
      return;
    }
    void load();
  };

  const editable = state === "ready" && file !== null && !file.isBinary;
  const fullPath = `${target.mount}:${target.path}`;
  const indicator: SaveIndicator = saving
    ? "saving"
    : saveFailed
      ? "error"
      : dirty
        ? "dirty"
        : "clean";

  return (
    <div className="flex h-full min-h-0 flex-col">
      <EditorToolbar
        path={fullPath}
        indicator={indicator}
        saveDisabled={!editable || !dirty || saving}
        onSave={() => void save()}
        isRefreshing={state === "loading"}
        onRefresh={reload}
      />

      {/* Body */}
      {state === "loading" ? (
        <p className="p-6 text-center text-sm text-muted-foreground">Loading {target.path}…</p>
      ) : state === "error" ? (
        <div className="flex h-full flex-col items-center justify-center gap-3 p-6">
          <p className="max-w-md text-center text-sm text-destructive">{error}</p>
          <Button variant="outline" size="sm" onClick={() => void load()}>
            Retry
          </Button>
        </div>
      ) : file === null ? null : file.isBinary ? (
        <div className="flex h-full items-center justify-center p-6">
          <div className="w-full max-w-sm space-y-2 rounded-lg border border-dashed border-border p-6 text-center">
            <Icon name="FileAttachment" className="mx-auto size-6 text-muted-foreground" />
            <p className="text-sm text-muted-foreground">
              {target.path} is a binary file ({formatBytes(file.size)}) and cannot
              be edited here. Use the SSH FS CLI or a remote shell instead.
            </p>
          </div>
        </div>
      ) : editable ? (
        <div className="relative min-h-0 flex-1">
          <RemoteCodeEditor
            value={draft}
            path={target.path}
            ariaLabel={`Edit ${target.path}`}
            theme={codeTheme.theme}
            themeMode={codeTheme.mode}
            onChange={applyDraft}
            onSave={() => void save()}
          />
        </div>
      ) : null}

      <ConfirmDialog
        open={confirmDiscard}
        title="Discard unsaved changes?"
        description={`Your edits to ${target.path} have not been saved. Reloading will discard them.`}
        confirmLabel="Discard"
        onConfirm={() => {
          clearDirtyDraft(target.mount, target.path);
          void load();
        }}
        onClose={() => setConfirmDiscard(false)}
      />
    </div>
  );
}
