export interface Entry { name: string; size: number; read(max: number, count?: (bytes: number) => void): Promise<Uint8Array> }

/** The files in a zip archive. Applicants send these, so nothing in them is trusted: `read` stops at `max` bytes,
 * and tells `count` what it unpacked, also when it fails. Two files can have the same name. */
export function zipEntries(data: Uint8Array): Entry[] {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  // The directory is at the end, after a comment of up to 64 KB
  let end = data.length - 22;
  while (end >= 0 && end > data.length - 66_000 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0 || view.getUint32(end, true) !== 0x06054b50) throw new Error("not a zip file");
  const entries: Entry[] = [];
  let at = view.getUint32(end + 16, true);
  for (let left = view.getUint16(end + 10, true); left > 0; left--) {
    if (view.getUint32(at, true) !== 0x02014b50) throw new Error("bad zip directory");
    const flags = view.getUint16(at + 8, true), method = view.getUint16(at + 10, true);
    const packed = view.getUint32(at + 20, true), size = view.getUint32(at + 24, true), start = view.getUint32(at + 42, true);
    const nameLength = view.getUint16(at + 28, true);
    const name = new TextDecoder().decode(data.subarray(at + 46, at + 46 + nameLength));
    entries.push({ name, size, read: async (max, count) => {
      if (flags & 1) throw new Error("protected by a password");
      const from = start + 30 + view.getUint16(start + 26, true) + view.getUint16(start + 28, true);
      const body = data.subarray(from, from + packed);
      if (method === 8) return inflate(body, max, count);
      if (method !== 0) throw new Error("packed in a way that is not supported");
      count?.(body.length);
      if (body.length > max) throw new Error("too large");
      // A copy: passing on a view would pass on the whole archive
      return new Uint8Array(body);
    } });
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return entries;
}

/** Counts while it unpacks, because a small file can unpack to gigabytes. */
async function inflate(data: Uint8Array, max: number, count?: (bytes: number) => void): Promise<Uint8Array> {
  const reader = new Blob([data as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    count?.(value.length);
    if (size > max) {
      await reader.cancel().catch(() => {});
      throw new Error("too large");
    }
    chunks.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) { all.set(chunk, at); at += chunk.length; }
  return all;
}
