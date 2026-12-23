import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { basename, dirname, extname, isAbsolute, join, relative, resolve } from "node:path";
import { inflateRawSync } from "node:zlib";
import type { Row } from "./input.js";
import { email, fold, nameTokens, phone } from "./normalize.js";
import type { Applicant } from "./types.js";

/** Applicants send these files, so nothing in them is trusted. */
const MAX_FILE = 25_000_000;
const MAX_TEXT = 10_000_000;
/** Word uses up to three per section. */
const MAX_HEADERS = 6;
const TIMEOUT_MS = 20_000;
/** Less text than this is a scan or a photo, not a resume. */
const MIN_CHARS = 80;

export interface Unread { file: string; reason: string }
export interface ResumeText { text: string; author?: string }

export const NEEDS_PDFTOTEXT = `Reading PDFs needs the free program pdftotext. Install it and run this again:
  macOS     brew install poppler
  Linux     sudo apt install poppler-utils
  Windows   winget install oschwartz10612.Poppler`;
const NO_PDFTOTEXT = "pdftotext is not installed";

/** Text and author of a PDF, Word or text file. Throws with a reason when it can't be read. */
export function readResumeFile(path: string): ResumeText {
  const file = resolve(path);
  if (statSync(file).size > MAX_FILE) throw new Error("larger than 25 MB");
  const type = extname(file).toLowerCase();
  let found: ResumeText;
  if (type === ".pdf") found = readPdf(file);
  else if (type === ".docx") found = readDocx(readFileSync(file));
  else if (type === ".txt" || type === ".md") found = { text: readFileSync(file, "utf8").slice(0, MAX_TEXT) };
  else throw new Error(type === ".doc" ? "old Word files are not supported, save them as .docx" : `${type || "nameless"} files are not supported`);
  if (found.text.replace(/\s/g, "").length < MIN_CHARS) throw new Error("has almost no text, so it may be a scan");
  return found;
}

function readPdf(file: string): ResumeText {
  const run = (command: string, args: string[]) =>
    execFileSync(command, args, { encoding: "utf8", timeout: TIMEOUT_MS, maxBuffer: MAX_TEXT, stdio: ["ignore", "pipe", "ignore"], windowsHide: true });
  let text: string;
  try {
    text = run("pdftotext", ["-q", "-enc", "UTF-8", "-l", "15", file, "-"]);
  } catch (error) {
    throw new Error((error as NodeJS.ErrnoException).code === "ENOENT" ? NO_PDFTOTEXT : "damaged or protected by a password");
  }
  let author: string | undefined;
  try {
    author = run("pdfinfo", ["-enc", "UTF-8", file]).match(/^Author:[ \t]*(\S.*)$/m)?.[1]?.trim();
  } catch { /* The author is a bonus */ }
  return { text, author };
}

/** A .docx file is a zip archive of XML files. */
function readDocx(zip: Buffer): ResumeText {
  try {
    const parts = zipEntries(zip);
    // Contact details are often in the page header
    const pages = [...parts.keys()].filter((n) => /^word\/header\d*\.xml$/.test(n)).sort().slice(0, MAX_HEADERS).concat("word/document.xml");
    const text = pages.map((n) => xmlText(parts.get(n)?.() ?? "")).join("\n");
    const core = parts.get("docProps/core.xml")?.() ?? "";
    const author = decode(core.match(/<dc:creator>([^<]{1,300})</)?.[1] ?? "").trim();
    return { text, author: author || undefined };
  } catch {
    throw new Error("damaged or protected by a password");
  }
}

function zipEntries(zip: Buffer): Map<string, () => string> {
  const end = zip.lastIndexOf(Buffer.from("PK\x05\x06", "latin1"));
  if (end < 0) throw new Error("not a zip file");
  const entries = new Map<string, () => string>();
  let at = zip.readUInt32LE(end + 16);
  for (let left = zip.readUInt16LE(end + 10); left > 0; left--) {
    if (zip.readUInt32LE(at) !== 0x02014b50) throw new Error("bad zip directory");
    const method = zip.readUInt16LE(at + 10), size = zip.readUInt32LE(at + 20), start = zip.readUInt32LE(at + 42);
    const nameLength = zip.readUInt16LE(at + 28);
    entries.set(zip.toString("utf8", at + 46, at + 46 + nameLength), () => {
      const from = start + 30 + zip.readUInt16LE(start + 26) + zip.readUInt16LE(start + 28);
      const data = zip.subarray(from, from + size);
      return (method === 0 ? data.subarray(0, MAX_TEXT) : inflateRawSync(data, { maxOutputLength: MAX_TEXT })).toString("utf8");
    });
    at += 46 + nameLength + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
  }
  return entries;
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

/** Words that appear in file names and headings but not in people's names. */
const NOT_A_NAME = new Set(
  ("resume resumes cv curriculum vitae final updated new copy draft version latest signed scan application profile summary objective contact " +
  "experience education skills employment history work professional personal details information about references page confidential " +
  "engineer engineering developer manager designer analyst nurse teacher accountant director senior junior lead staff software data product " +
  "project program marketing sales assistant associate administrator specialist consultant coordinator supervisor technician scientist intern " +
  "university college school company inc llc street avenue road the and of for with").split(" "),
);
const words = (text: string) => nameTokens(text.replace(/(?<=\p{Ll})(?=\p{Lu})/gu, " ").replace(/[\d_]+/g, " "));

function nameLine(line: string): string | null {
  const text = line.split(/[|•·\t]|\s{3,}/)[0]!.trim();
  if (text.length > 60 || !/^[\p{L}\p{M}'’.,()\s-]+$/u.test(text)) return null;
  // "Portland, OR"
  if (/,\s*\p{Lu}{2}$/u.test(text) && !/,\s*(?:MD|RN|JD|PE|MA|MS|BA|BS|JR|SR)$/i.test(text)) return null;
  const tokens = nameTokens(text);
  if (!tokens.length || tokens.length > 5) return null;
  // 李明 has no space and no capitals
  if (/^\p{Lo}/u.test(text)) return text;
  return tokens.length > 1 && text.split(/[\s,]+/).filter((w) => /^\p{Lu}/u.test(w)).length > 1 ? text : null;
}

/**
 * The name on a resume. It is `sure` when the file name or email agrees with it.
 * Otherwise it may be a city or a heading, and is only good enough to display.
 */
export function guessName(file: string, text: string, mail = ""): { name: string; sure: boolean } {
  const stem = basename(file, extname(file));
  const top = text.slice(0, 5_000).split(/\r?\n/).map((l) => l.trim()).filter(Boolean).slice(0, 12);
  const headings = top.map(nameLine);
  const known = `${fold(stem)} ${fold(mail.split("@")[0]!)}`;
  const agrees = (t: string) => (t.length > 2 || /\p{Lo}/u.test(t)) && !NOT_A_NAME.has(t) && known.includes(t);
  const agreed = headings.find((h) => h && nameTokens(h).some(agrees));
  if (agreed) return { name: agreed, sure: true };
  const first = headings[0];
  if (first && !first.includes(",") && !nameTokens(first).some((t) => NOT_A_NAME.has(t))) return { name: first, sure: false };
  const fromFile = words(stem).filter((w) => !NOT_A_NAME.has(w));
  const name = fromFile.length > 1 && fromFile.length < 5 ? fromFile.map((w) => w[0]!.toUpperCase() + w.slice(1)).join(" ") : "";
  return { name, sure: false };
}

/** The applicant's own details, which come before any references. */
export function contactDetails(text: string): Pick<Applicant, "email" | "phone"> {
  const own = text.slice(0, 60_000).split(/^[ \t]*(?:professional |personal )?references?[ \t:]*$/im)[0]!;
  const mail = own.match(/[^\s<>,;:|()@]{1,64}@[^\s<>,;:|()@]{3,200}/)?.[0];
  // Narrow columns can break a number over two lines
  return { email: email(mail) ? mail : undefined, phone: findPhone(own) ?? findPhone(own.replace(/\s+/g, " ")) };
}

/** International numbers, then American ones, which often follow a zip code, then the rest. */
const PHONES = [
  /\+\d[\d ().\u2011-]{6,20}\d\b/g,
  /(?<!\d)\(?\d{3}\)?[ .\u2011-]?\d{3}[ .\u2011-]\d{4}\b/g,
  /(?:\(|\b)\d[\d ().\u2011-]{6,20}\d\b/g,
];
function findPhone(text: string): string | undefined {
  for (const pattern of PHONES) {
    const found = text.match(pattern)?.find((n) => {
      const digits = n.replace(/\D/g, "").length;
      // "2015 - 2020" and "05.2015 - 03.2020" are dates
      return !/\b(?:19|20)\d\d\s*[-.\u2011]?\s*(?:\d\d\.)?(?:19|20)\d\d\b/.test(n) && (n.startsWith("+") ? digits >= 8 : digits === 10 || digits === 11) && phone(n);
    });
    if (found) return found;
  }
  return undefined;
}

/** One applicant per resume in a folder and the folders inside it. */
export function readFolder(folder: string): { people: Applicant[]; unread: Unread[] } {
  const files = readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile() && !/^[.~]/.test(f.name))
    .map((f) => relative(folder, join(f.parentPath, f.name)))
    .filter((f) => !f.split(/[\\/]/).some((part) => part.startsWith(".")))
    .sort();
  const people: Applicant[] = [], unread: Unread[] = [], unsure = new Set<Applicant>();
  for (const file of files) {
    // Cover letters name the employer's contact details, which everyone shares
    if (/cover[\s_-]*letter/i.test(basename(file))) { unread.push({ file, reason: "cover letters are skipped" }); continue; }
    try {
      const { text, author } = readResumeFile(join(folder, file));
      const contact = contactDetails(text), { name, sure } = guessName(file, text, contact.email);
      const person: Applicant = { id: file, name, ...contact, resume: text, resumeAuthor: author };
      people.push(person);
      if (!sure) unsure.add(person);
    } catch (error) {
      unread.push({ file, reason: (error as Error).message });
    }
  }
  // Two files with one email are often one person. A guessed name must not turn them into two.
  const uses = new Map<string, number>();
  const contacts = (p: Applicant) => [email(p.email), phone(p.phone)].filter((v) => v !== null);
  for (const p of people) for (const v of contacts(p)) uses.set(v, (uses.get(v) ?? 0) + 1);
  for (const p of unsure) if (contacts(p).some((v) => uses.get(v)! > 1)) p.name = "";
  return { people, unread };
}

/** Fill in resumes that a spreadsheet refers to by file name. */
export function attachResumes(people: Row[], spreadsheet: string): Unread[] {
  const folder = realpathSync(dirname(resolve(spreadsheet))), unread: Unread[] = [];
  for (const person of people) {
    const file = person.resumeFile?.trim();
    if (!file || person.resume) continue;
    try {
      const path = realpathSync(resolve(folder, file)), inside = relative(folder, path);
      // The names come from a file someone may have sent you
      if (inside.startsWith("..") || isAbsolute(inside)) throw new Error("outside the spreadsheet's folder");
      const { text, author } = readResumeFile(path);
      person.resume = text;
      person.resumeAuthor ??= author;
    } catch (error) {
      unread.push({ file, reason: (error as NodeJS.ErrnoException).code === "ENOENT" ? "not found" : (error as Error).message });
    }
  }
  return unread;
}

/** One line per reason, so a hundred scans don't fill the screen. */
export function unreadSummary(unread: Unread[]): string {
  const reasons = new Map<string, string[]>();
  for (const { file, reason } of unread) reasons.set(reason, [...(reasons.get(reason) ?? []), file]);
  const lines = [...reasons].map(([reason, files]) => `  ${reason} (${files.length}): ${files.slice(0, 3).join(", ")}${files.length > 3 ? ", …" : ""}`);
  return [`Not read, so not checked:`, ...lines, ...(reasons.has(NO_PDFTOTEXT) ? [NEEDS_PDFTOTEXT] : [])].join("\n");
}
