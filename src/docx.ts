import type { ResumeText } from "./resume.js";

/** Applicants send these files, so nothing in them is trusted. */
const MAX_TEXT = 10_000_000;
/** Word uses up to three per section. */
const MAX_HEADERS = 6;

/** A .docx file is a zip archive of XML files. */
export async function readDocx(data: Uint8Array): Promise<ResumeText> {
  const parts = zipEntries(data);
  const read = async (name: string) => (await parts.get(name)?.()) ?? "";
  // Word on the web can call the main part document2.xml
  const main = (await read("_rels/.rels")).match(/<Relationship\b[^>]*\/officeDocument"[^>]*>/)?.[0].match(/\bTarget="\/?([^"]+)"/)?.[1];
  const body = main && parts.has(main) ? main : "word/document.xml";
  // Contact details are often in the page header
  const pages = [...parts.keys()].filter((n) => /^word\/header\d*\.xml$/.test(n)).sort().slice(0, MAX_HEADERS).concat(body);
  const text: string[] = [];
  for (const page of pages) text.push(xmlText(await read(page)));
  const author = decode((await read("docProps/core.xml")).match(/<dc:creator>([^<]{1,300})</)?.[1] ?? "").trim();
  return { text: text.join("\n"), author: author || undefined };
}

function zipEntries(data: Uint8Array): Map<string, () => Promise<string>> {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const text = (from: number, to: number) => new TextDecoder().decode(data.subarray(from, to));
  // The directory is at the end, after a comment of up to 64 KB
  let end = data.length - 22;
  while (end >= 0 && end > data.length - 66_000 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0 || view.getUint32(end, true) !== 0x06054b50) throw new Error("not a zip file");
  const entries = new Map<string, () => Promise<string>>();
  let at = view.getUint32(end + 16, true);
  for (let left = view.getUint16(end + 10, true); left > 0; left--) {
    if (view.getUint32(at, true) !== 0x02014b50) throw new Error("bad zip directory");
    const method = view.getUint16(at + 10, true), size = view.getUint32(at + 20, true), start = view.getUint32(at + 42, true);
    const nameLength = view.getUint16(at + 28, true);
    entries.set(text(at + 46, at + 46 + nameLength), async () => {
      const from = start + 30 + view.getUint16(start + 26, true) + view.getUint16(start + 28, true);
      return method === 0 ? text(from, from + Math.min(size, MAX_TEXT)) : inflate(data.subarray(from, from + size));
    });
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return entries;
}

/** Stops at MAX_TEXT, because a small file can unpack to gigabytes. */
async function inflate(data: Uint8Array): Promise<string> {
  const reader = new Blob([data as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
  const decoder = new TextDecoder();
  let out = "", size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return out + decoder.decode();
    size += value.length;
    if (size > MAX_TEXT) {
      await reader.cancel().catch(() => {});
      throw new Error("too large");
    }
    out += decoder.decode(value, { stream: true });
  }
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decode = (s: string) => s.replace(/&(?:#x([\da-f]{1,6})|#(\d{1,7})|(\w{2,4}));/gi, (all, hex, dec, name) => {
  if (name) return ENTITIES[name] ?? all;
  const code = hex ? parseInt(hex, 16) : Number(dec);
  return code <= 0x10ffff ? String.fromCodePoint(code) : " ";
});

function xmlText(xml: string): string {
  let out = "", inText = false, fallback = 0;
  for (let at = 0; ;) {
    const open = xml.indexOf("<", at), close = xml.indexOf(">", open);
    if (open < 0 || close < 0) return out;
    if (inText && !fallback) out += decode(xml.slice(at, open));
    const tag = xml.slice(open + 1, close);
    const name = tag.match(/^\/?[\w:]+/)?.[0];
    // Text boxes are stored twice, the second time for old versions of Word
    if (name === "mc:Fallback" && !tag.endsWith("/")) fallback++;
    else if (name === "/mc:Fallback") fallback--;
    else if (name === "w:t") inText = !tag.endsWith("/");
    else if (name === "/w:t") inText = false;
    else if (!fallback && (name === "/w:p" || name === "w:br" || name === "w:cr")) out += "\n";
    else if (!fallback && name === "w:tab") out += "\t";
    at = close + 1;
  }
}

