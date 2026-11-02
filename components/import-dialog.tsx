// Import SSH FS configs from an exported JSON file (or pasted text). The
// file is parsed client-side with the same shared format helpers the server
// uses; validation errors show here, and the parsed entries (config fields
// plus any `secrets`) are sent to `configs_import` for the server-side
// upsert-by-name merge.
import { useEffect, useRef, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { parseConnectionFile, type ConnectionEntry } from "../lib/connection-file";

export function ImportDialog({
  open,
  onClose,
  onImport,
}: {
  open: boolean;
  onClose: () => void;
  onImport: (configs: ConnectionEntry[]) => Promise<void>;
}) {
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setText("");
      setError(null);
      setBusy(false);
    }
  }, [open]);

  const readFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      setText(String(reader.result ?? ""));
      setError(null);
    };
    reader.onerror = () => setError("Could not read the selected file");
    reader.readAsText(file);
  };

  const submit = async () => {
    let configs: ConnectionEntry[];
    try {
      configs = parseConnectionFile(text);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
      return;
    }
    setError(null);
    setBusy(true);
    try {
      await onImport(configs);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent className="w-full max-w-lg">
        <DialogHeader>
          <DialogTitle>Import SSH FS configs</DialogTitle>
          <DialogDescription>
            Paste the JSON from an export, or choose a file. Configs with the
            same name are replaced; new ones are added. Passwords and key
            paths travel inside the file — treat it like a credentials file
            and keep it safe.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Label htmlFor="import-json">Connection JSON</Label>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 text-xs"
              onClick={() => fileRef.current?.click()}
            >
              Choose file…
            </Button>
            <input
              ref={fileRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file !== undefined) readFile(file);
                event.target.value = "";
              }}
            />
          </div>
          <textarea
            id="import-json"
            value={text}
            onChange={(event) => {
              setText(event.target.value);
              setError(null);
            }}
            spellCheck={false}
            placeholder={'{"version":1,"configs":[{"name":"prod","host":"10.0.0.5","user":"deploy"}]}'}
            className="h-44 w-full rounded-md border border-input bg-background p-2 font-mono text-xs outline-none focus-visible:ring-1 focus-visible:ring-ring"
          />
          <p className="text-xs text-muted-foreground">
            Exported files (and <code className="font-mono">bb sshfs list --json</code> output)
            are accepted. Passwords and passphrases ride along in the file.
          </p>
          {error !== null ? <p className="text-sm text-destructive">{error}</p> : null}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} disabled={busy || text.trim() === ""}>
            {busy ? "Importing…" : "Import"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}