import { decode } from "./docx.js";
import { zipEntries } from "./zip.js";

/** Applicants or their agencies may send these files, so nothing in them is trusted. */
const MAX_PART = 200_000_000;
const MAX_COLUMNS = 1_000;
/** All cells together. A small file can point a million cells at one long text. */
const MAX_CHARS = 300_000_000;

interface Tag { name: string; attributes: string; opens: boolean; closes: boolean; before: string }

/** Tags in order, each with the text in front of it. Some programs write <x:row> instead of <row>. */
function* tags(xml: string): Generator<Tag> {
  for (let at = 0; ;) {
    const open = xml.indexOf("<", at);
    if (open < 0) return;
    const comment = xml.startsWith("<!--", open), data = xml.startsWith("<![CDATA[", open);
    const close = xml.indexOf(comment ? "-->" : data ? "]]>" : ">", open);
    if (close < 0) return;
    const before = xml.slice(at, open);
    if (comment || data) yield { name: "", attributes: "", opens: false, closes: false, before: before + (data ? xml.slice(open + 9, close).replace(/&/g, "&amp;") : "") };
    else {
      const tag = xml.slice(open + 1, close), name = tag.match(/^\/?(?:[\w.-]+:)?([\w.-]+)/)?.[1] ?? "";
      yield { name, attributes: tag, opens: !tag.startsWith("/"), closes: tag.startsWith("/") || tag.endsWith("/"), before };
    }
    at = close + (comment || data ? 3 : 1);
  }
}
const attribute = (tag: string, name: string) => {
  const found = tag.match(new RegExp(`\\s(?:[\\w.-]+:)?${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`));
  return found ? decode(found[1] ?? found[2]!) : undefined;
};
/** Excel writes control characters as _x000D_. */
const unescape = (text: string) => decode(text).replace(/_x([\dA-Fa-f]{4})_/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));

/** The texts that cells refer to by number. Formatted text comes in several pieces. */
function sharedStrings(xml: string): string[] {
  const out: string[] = [];
  let text = "", inText = false, reading = 0;
  for (const t of tags(xml)) {
    if (inText) text += t.before;
    if (t.name === "si") {
      if (t.opens) text = "";
      if (t.closes) out.push(unescape(text));
    } else if (t.name === "rPh") reading += t.closes ? -1 : 1; // How to pronounce Japanese, not part of the text
    else if (t.name === "t") inText = t.opens && !t.closes && !reading;
  }
  return out;
}

/** Column 0 for "A5", 27 for "AB5". */
function column(reference: string): number {
  let n = 0;
  for (const c of reference.match(/^[A-Z]{1,3}/i)?.[0].toUpperCase() ?? "") n = n * 26 + c.charCodeAt(0) - 64;
  return n - 1;
}

/** 1.4155550142E10 is a phone number. Excel keeps 15 digits, so a longer number has lost some and must not match another. */
function number(text: string): string {
  const n = Number(text);
  if (!text.trim() || !Number.isFinite(n)) return text;
  return Math.abs(n) >= 1e15 ? n.toExponential().replace("e", "E") : String(n);
}

function sheetRows(xml: string, strings: string[]): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], next = 0, at = 0, type = "", value = "", inside = false, reading = 0, size = 0;
  for (const t of tags(xml)) {
    if (inside) value += t.before;
    if (t.name === "row") {
      if (t.opens) { row = []; next = 0; }
      if (t.closes) rows.push(Array.from(row, (v) => v ?? ""));
    } else if (t.name === "c") {
      if (t.opens) {
        // Empty cells are left out, so the reference says which column this is
        const named = column(attribute(t.attributes, "r") ?? "");
        at = named >= 0 ? named : next;
        next = at + 1;
        type = attribute(t.attributes, "t") ?? "n";
        value = "";
      }
      if (t.closes && value && at < MAX_COLUMNS) {
        row[at] = type === "s" ? strings[Number(value)] ?? "" : type === "n" ? number(value) : type === "e" ? "" : unescape(value);
        if ((size += row[at]!.length) > MAX_CHARS) throw new Error("too large");
      }
    } else if (t.name === "rPh") reading += t.closes ? -1 : 1;
    // <v> is a value and <is><t> is text in the cell itself. A formula, <f>, is neither.
    else if (t.name === "v" || t.name === "t") inside = t.opens && !t.closes && !reading;
  }
  return rows.filter((r) => r.some((v) => v.trim()));
}

/** The first visible sheet with anything in it, and the names of the other ones that have something. */
export async function readXlsx(data: Uint8Array): Promise<{ rows: string[][]; others: string[] }> {
  const parts = new Map(zipEntries(data).map((e) => [e.name.replace(/\\/g, "/").replace(/^\//, "").toLowerCase(), e]));
  const read = async (name: string) => new TextDecoder().decode((await parts.get(name.toLowerCase())?.read(MAX_PART)) ?? new Uint8Array());
  const relations = async (name: string) => [...tags(await read(name))].filter((t) => t.name === "Relationship" && t.opens)
    .map((t) => ({ id: attribute(t.attributes, "Id") ?? "", type: attribute(t.attributes, "Type") ?? "", target: attribute(t.attributes, "Target") ?? "" }));
  const book = (await relations("_rels/.rels")).find((r) => r.type.endsWith("/officeDocument"))?.target.replace(/^\//, "") ?? "xl/workbook.xml";
  const folder = book.replace(/[^/]*$/, "");
  const links = await relations(`${folder}_rels/${book.slice(folder.length)}.rels`);
  const path = (target: string) => (target.startsWith("/") ? target.slice(1) : new URL(target, `file:///${folder}`).pathname.slice(1));
  const sheets = [...tags(await read(book))].filter((t) => t.name === "sheet" && t.opens && !/hidden/i.test(attribute(t.attributes, "state") ?? ""));
  const texts = links.find((l) => l.type.endsWith("/sharedStrings"));
  const strings = sharedStrings(await read(texts ? path(texts.target) : `${folder}sharedStrings.xml`));
  let rows: string[][] = [];
  const others: string[] = [];
  for (const sheet of sheets.slice(0, 50)) {
    const link = links.find((l) => l.id === attribute(sheet.attributes, "id") && l.type.endsWith("/worksheet"));
    if (!link) continue;
    const found = sheetRows(await read(path(link.target)), strings);
    if (!found.length) continue;
    if (rows.length) others.push(attribute(sheet.attributes, "name") ?? "");
    else rows = found;
  }
  if (!sheets.length) throw new Error("no sheets");
  return { rows, others };
}
