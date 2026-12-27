export type BoundedReadResult =
  { ok: true; text: string } | { ok: false; reason: "too_large" | "read_error" };

/**
 * Streams a request body up to `maxBytes` within `timeoutMs`, canceling the
 * underlying reader on overflow or timeout so oversized/slow payloads cannot
 * buffer unbounded memory.
 */
export async function readBoundedText(
  request: Request,
  maxBytes: number,
  timeoutMs = 5000,
): Promise<BoundedReadResult> {
  const reader = request.body?.getReader();
  if (!reader) {
    return { ok: true, text: "" };
  }
  const deadline = Date.now() + timeoutMs;
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (true) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        await reader.cancel().catch(() => {});
        return { ok: false, reason: "read_error" };
      }

      let timer: ReturnType<typeof setTimeout> | undefined;
      const chunkRes = await Promise.race([
        reader.read(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error("body_timeout")), remaining);
        }),
      ]).finally(() => {
        if (timer) clearTimeout(timer);
      });

      if (chunkRes.done) break;
      const value = chunkRes.value;
      if (!value) continue;

      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        return { ok: false, reason: "too_large" };
      }
      chunks.push(value);
    }
  } catch {
    await reader.cancel().catch(() => {});
    return { ok: false, reason: "read_error" };
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { ok: true, text: new TextDecoder("utf-8").decode(merged) };
}
