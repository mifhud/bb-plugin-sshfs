// Frontend upload transport: base64-encode a File and stream it to the
// plugin's chunked upload HTTP route, one slice at a time.
//
// RPC carries JSON only and multipart would trip the local-route content-type
// guard, so each chunk is a JSON body with the bytes base64-encoded.
import { UPLOAD_CHUNK_BYTES, UPLOAD_ROUTE } from "../contract";
import { joinRel } from "./utils";

/** Base64-encode bytes without spreading a huge array onto the call stack. */
export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const step = 0x8000;
  for (let index = 0; index < bytes.length; index += step) {
    binary += String.fromCharCode(...bytes.subarray(index, index + step));
  }
  return btoa(binary);
}

/** URL of the upload route for one root-relative path at one offset. */
export function uploadUrl(
  pluginId: string,
  mount: string,
  path: string,
  offset: number,
): string {
  const query = new URLSearchParams({
    mount,
    path,
    offset: String(offset),
  });
  return `/api/v1/plugins/${encodeURIComponent(pluginId)}/http${UPLOAD_ROUTE}?${query.toString()}`;
}

async function postChunk(
  url: string,
  bytes: Uint8Array,
  signal: AbortSignal | undefined,
): Promise<void> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ data: bytesToBase64(bytes) }),
    signal,
  });
  if (response.ok) return;
  let message = `Upload failed (${response.status})`;
  try {
    const body = (await response.json()) as { error?: unknown };
    if (typeof body.error === "string") message = body.error;
  } catch {
    // Non-JSON error body: keep the status message.
  }
  throw new Error(message);
}

function aborted(): DOMException {
  return new DOMException("Upload canceled", "AbortError");
}

function throwIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted === true) throw aborted();
}

export type UploadFileOptions = {
  pluginId: string;
  mount: string;
  /** Root-relative target directory ("" = the mount root). */
  target: string;
  /** Browser File to send; its name becomes the remote file name. */
  file: File;
  signal?: AbortSignal;
  /** Raw bytes accepted by the server since the previous call. */
  onProgress?: (bytes: number) => void;
};

/**
 * Upload one file. It is split into `UPLOAD_CHUNK_BYTES` chunks; offset 0
 * truncates/creates the remote file, later offsets extend it. The server
 * creates missing parent directories, so a nested target needs no mkdir pass.
 */
export async function uploadFile(options: UploadFileOptions): Promise<void> {
  const remote = joinRel(options.target, options.file.name);
  const size = options.file.size;
  if (size === 0) {
    await postChunk(
      uploadUrl(options.pluginId, options.mount, remote, 0),
      new Uint8Array(0),
      options.signal,
    );
    return;
  }
  let offset = 0;
  while (offset < size) {
    throwIfAborted(options.signal);
    const end = Math.min(offset + UPLOAD_CHUNK_BYTES, size);
    const bytes = new Uint8Array(await options.file.slice(offset, end).arrayBuffer());
    await postChunk(
      uploadUrl(options.pluginId, options.mount, remote, offset),
      bytes,
      options.signal,
    );
    offset = end;
    options.onProgress?.(bytes.byteLength);
  }
}
