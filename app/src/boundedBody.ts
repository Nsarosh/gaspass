/**
 * boundedBody.ts — capped response-body reads for browser fetches.
 *
 * `res.text()` / `res.json()` download the WHOLE body before any
 * length check can run, so a broken or hostile endpoint could stream
 * unbounded data into the tab (the post-download length check in the
 * indexer client never bounded the download itself). These helpers
 * read the body as a stream and cancel as soon as the byte cap is
 * exceeded; an over-cap Content-Length is rejected before reading.
 * The text()/json() fallbacks exist only for injected test doubles
 * and stream-less environments — a real fetch Response always
 * carries a readable body stream.
 */

export interface BoundedBodyResponse {
  body?: ReadableStream<Uint8Array> | null;
  headers?: { get(name: string): string | null };
  text?: () => Promise<string>;
  json?: () => Promise<unknown>;
}

export class ResponseTooLargeError extends Error {
  constructor(maxBytes: number) {
    super(`response body above the ${maxBytes}-byte bound`);
    this.name = 'ResponseTooLargeError';
  }
}

export async function readBoundedText(
  res: BoundedBodyResponse,
  maxBytes: number,
): Promise<string> {
  const declared = res.headers?.get('content-length');
  if (declared !== null && declared !== undefined && /^\d+$/.test(declared.trim())) {
    if (Number(declared) > maxBytes) {
      await res.body?.cancel().catch(() => undefined);
      throw new ResponseTooLargeError(maxBytes);
    }
  }
  if (res.body && typeof res.body.getReader === 'function') {
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value) continue;
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel().catch(() => undefined);
          throw new ResponseTooLargeError(maxBytes);
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    const merged = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      merged.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return new TextDecoder().decode(merged);
  }
  if (res.text) {
    const text = await res.text();
    if (new TextEncoder().encode(text).byteLength > maxBytes) {
      throw new ResponseTooLargeError(maxBytes);
    }
    return text;
  }
  throw new Error('response has no readable body');
}

export async function readBoundedJson(
  res: BoundedBodyResponse,
  maxBytes: number,
): Promise<unknown> {
  if ((res.body && typeof res.body.getReader === 'function') || res.text) {
    return JSON.parse(await readBoundedText(res, maxBytes)) as unknown;
  }
  if (res.json) {
    // Injected test doubles only: a real Response takes the streamed
    // path above. Still refuse a payload whose serialized size is
    // over the cap, so the bound holds for every caller.
    const payload = await res.json();
    if (new TextEncoder().encode(JSON.stringify(payload) ?? '').byteLength > maxBytes) {
      throw new ResponseTooLargeError(maxBytes);
    }
    return payload;
  }
  throw new Error('response has no readable body');
}
