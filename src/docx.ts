import type { ResumeText } from "./resume.js";
import { zipEntries } from "./zip.js";

/** Applicants send these files, so nothing in them is trusted. */
const MAX_TEXT = 10_000_000;
/** Word uses up to three per section. */
const MAX_HEADERS = 6;

/** A .docx file is a zip archive of XML files. */
export async function readDocx(data: Uint8Array): Promise<ResumeText> {
  const parts = new Map(zipEntries(data).map((e) => [e.name, e]));
  const read = async (name: string) => new TextDecoder().decode((await parts.get(name)?.read(MAX_TEXT)) ?? new Uint8Array());
  // Word on the web can call the main part document2.xml
  const main = (await read("_rels/.rels")).match(/<Relationship\b[^>]*\/officeDocument"[^>]*>/)?.[0].match(/\bTarget="\/?([^"]+)"/)?.[1];
  const body = main && parts.has(main) ? main : "word/document.xml";
  // Contact details are often in the page header
  const pages = [...parts.keys()].filter((n) => /^word\/header\d*\.xml$/.test(n)).sort().slice(0, MAX_HEADERS).concat(body);
  const text: string[] = [];
  const links: string[] = [];
  for (const page of pages) {
    const xml = await read(page);
    text.push(xmlText(xml));
    // Word keeps an address as a field in the text, or in a list next to the page
    for (const [, url] of xml.matchAll(/\bHYPERLINK\s{1,20}(?:"|&quot;)([^"&<]{1,500})/g)) links.push(url!);
  }
  const author = decode((await read("docProps/core.xml")).match(/<dc:creator>([^<]{1,300})</)?.[1] ?? "").trim();
  for (const page of [...pages].reverse()) {
    const relations = await read(page.replace(/([^/]*)$/, "_rels/$1.rels"));
    for (const [tag] of relations.slice(0, 1_000_000).matchAll(/<Relationship\b[^>]*\/hyperlink"[^>]*>/g)) links.push(decode(tag.match(/\bTarget="([^"]{1,500})"/)?.[1] ?? ""));
  }
  return { text: text.join("\n"), author: author || undefined, links };
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
export const decode = (s: string) => s.replace(/&(?:#x([\da-f]{1,6})|#(\d{1,7})|(\w{2,4}));/gi, (all, hex, dec, name) => {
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

