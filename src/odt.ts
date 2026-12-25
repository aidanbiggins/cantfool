import { decode } from "./docx.js";
import type { ResumeText } from "./resume.js";
import { zipEntries } from "./zip.js";

const MAX_TEXT = 10_000_000;

/** An .odt file, as LibreOffice saves it, is a zip archive of XML files. */
export async function readOdt(data: Uint8Array): Promise<ResumeText> {
  const parts = new Map(zipEntries(data).map((e) => [e.name, e]));
  const read = async (name: string) => new TextDecoder().decode((await parts.get(name)?.read(MAX_TEXT)) ?? new Uint8Array());
  // Contact details are often in the page header, which is stored with the styles
  const styles = await read("styles.xml"), from = styles.indexOf("<office:master-styles");
  const body = await read("content.xml"), text = (from < 0 ? "" : xmlText(styles.slice(from))) + xmlText(body);
  const about = await read("meta.xml");
  const author = decode((about.match(/<meta:initial-creator>([^<]{1,300})</) ?? about.match(/<dc:creator>([^<]{1,300})</))?.[1] ?? "").trim();
  const links = [...body.matchAll(/<text:a\b[^>]*?\bxlink:href="([^"]{1,500})"/g)].map((m) => decode(m[1]!));
  return { text, author: author || undefined, links };
}

/** Comments, deleted text and descriptions of pictures are not on the page. */
const HIDDEN = new Set(["office:annotation", "text:tracked-changes", "svg:title", "svg:desc"]);

function xmlText(xml: string): string {
  let out = "", paragraphs = 0, hidden = 0;
  for (let at = 0; ;) {
    const open = xml.indexOf("<", at), close = xml.indexOf(">", open);
    if (open < 0 || close < 0) return out;
    if (paragraphs > 0 && !hidden) out += decode(xml.slice(at, open).replace(/\s+/g, " "));
    const tag = xml.slice(open + 1, close), empty = tag.endsWith("/"), ends = tag.startsWith("/");
    const name = tag.match(/^\/?([\w:-]+)/)?.[1] ?? "";
    if (HIDDEN.has(name)) hidden += empty ? 0 : ends ? -1 : 1;
    else if (hidden) { /* skip */ }
    else if (name === "text:p" || name === "text:h") {
      // A text box is a paragraph inside a paragraph
      if (ends || empty || paragraphs) out += "\n";
      if (!empty) paragraphs += ends ? -1 : 1;
    } else if (name === "text:line-break") out += "\n";
    else if (name === "text:tab") out += "\t";
    else if (name === "text:s") out += " ".repeat(Math.min(Number(tag.match(/\btext:c="(\d{1,3})"/)?.[1] ?? 1), 100));
    at = close + 1;
  }
}
