import { readDocx } from "./docx.js";
import type { Row } from "./input.js";
import { clean, email, emails, fold, nameTokens, ownPart, ownProfiles, phone, phoneBook, phoneParts, profile, samePerson } from "./normalize.js";
import { readOdt } from "./odt.js";
import type { Applicant } from "./types.js";
import { zipEntries } from "./zip.js";

const MAX_FILE = 25_000_000;
const MAX_TEXT = 10_000_000;
/** For all .zip files together: as they are, unpacked, and how many files are in them. */
const MAX_ZIP = 500_000_000, MAX_UNPACKED = 1_000_000_000, MAX_ZIPPED_FILES = 20_000;
/** Less text than this is a scan or a photo, not a resume. */
const MIN_CHARS = 80;
/** More text than this, about 300 pages, isn't one either. */
const MAX_CHARS = 1_000_000;

export interface Unread { file: string; reason: string }
export interface ResumeText {
  text: string;
  author?: string;
  /** Addresses behind the text, such as the one behind the word "LinkedIn". */
  links?: string[];
}
/** A resume file, on disk or dropped on a web page. */
export interface Source { file: string; size: number; bytes(): Promise<Uint8Array> }
export type PdfReader = (data: Uint8Array) => Promise<ResumeText>;

const baseName = (file: string) => file.split(/[\\/]/).at(-1)!;
const extension = (file: string) => baseName(file).match(/(?<=.)\.[^.]*$/)?.[0] ?? "";

/** Text and author of a PDF, Word, .odt or text file. Throws with a reason when it can't be read. */
export async function readDocument(source: Source, readPdf: PdfReader): Promise<ResumeText> {
  if (source.size > MAX_FILE) throw new Error("larger than 25 MB");
  const type = extension(source.file).toLowerCase();
  let found: ResumeText;
  if (type === ".txt" || type === ".md") {
    const data = await source.bytes();
    found = { text: new TextDecoder(data[0] === 0xff && data[1] === 0xfe ? "utf-16le" : "utf-8").decode(data).slice(0, MAX_TEXT) };
  } else if (type === ".pdf" || type === ".docx" || type === ".odt") {
    const data = await source.bytes();
    try {
      found = await (type === ".pdf" ? readPdf : type === ".odt" ? readOdt : readDocx)(data);
    } catch (error) {
      throw error instanceof TimeoutError ? error : new Error("damaged or protected by a password");
    }
  } else throw new Error(NOT_SUPPORTED[type] ?? (type ? `${type} files are not supported` : "files without an ending such as .pdf are not supported"));
  if (found.text.replace(/\s/g, "").length < MIN_CHARS) throw new Error("has almost no text, so it may be a scan");
  if (found.text.length > MAX_CHARS) throw new Error("has far more text than a resume");
  // Some fonts don't say which letters they draw, so the text comes out as control characters
  if ((found.text.match(/[\0-\x08\x0e-\x1f\ufffd\ue000-\uf8ff]/g)?.length ?? 0) > found.text.length / 5) throw new Error("its text is stored in a way that can't be read");
  return found;
}
export class TimeoutError extends Error {}
const NOT_SUPPORTED: Record<string, string> = {
  ".doc": "old Word files are not supported, save them as .docx",
  ".rtf": ".rtf files are not supported, save them as .docx",
  ".pages": ".pages files are not supported, export them as PDF",
  ".csv": "a spreadsheet is checked on its own, so scan the .csv file itself",
  ".xlsx": "a spreadsheet is checked on its own, so scan the .xlsx file itself",
  ".xls": "old Excel files are not supported, save them as .xlsx",
  ".zip": "a .zip file inside another one is not opened",
};

/** Replace each .zip file by the files in it. */
export async function openZips(sources: Source[]): Promise<{ sources: Source[]; unread: Unread[] }> {
  const found: Source[] = [], unread: Unread[] = [];
  let room = MAX_ZIP, unpacked = 0, count = 0;
  for (const source of sources) {
    if (extension(source.file).toLowerCase() !== ".zip") { found.push(source); continue; }
    try {
      if ((room -= source.size) < 0) throw new Error("more than 500 MB of .zip files");
      let entries;
      try {
        entries = zipEntries(await source.bytes());
      } catch {
        throw new Error("damaged, or a kind of .zip that is not supported");
      }
      // Folders, and the hidden files that macOS adds
      entries = entries.filter((e) => !/[\\/]$/.test(e.name) && !e.name.split(/[\\/]/).some((part) => /^[.~]/.test(part)));
      if (!entries.length) throw new Error("an empty .zip file");
      if ((count += entries.length) > MAX_ZIPPED_FILES) throw new Error("more than 20,000 files in .zip files");
      // Names in an old encoding can all turn into the same question marks
      const used = new Set<string>(), copies = new Map<string, number>();
      for (const e of entries) {
        let name = e.name;
        while (used.has(name)) {
          const copy = (copies.get(e.name) ?? 1) + 1;
          copies.set(e.name, copy);
          name = e.name.replace(/(\.[^./\\]*)?$/, ` (${copy})$1`);
        }
        used.add(name);
        found.push({ file: `${source.file}/${name}`, size: e.size,
        bytes: async () => {
          if (unpacked > MAX_UNPACKED) throw new Error(".zip files that unpack to more than 1 GB");
          try {
            return await e.read(MAX_FILE, (bytes) => { unpacked += bytes; });
          } catch {
            throw new Error("damaged or protected by a password");
          }
        } });
      }
    } catch (error) {
      unread.push({ file: source.file, reason: (error as Error).message });
    }
  }
  return { sources: found, unread };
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
  const stem = baseName(file).slice(0, -extension(file).length || undefined);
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

/** The applicant's own details. */
export function contactDetails(text: string): Pick<Applicant, "email" | "phone"> {
  const own = ownPart(text);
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

/** One applicant per resume. */
export async function readResumes(sources: Source[], readPdf: PdfReader, progress?: (done: number) => void): Promise<{ people: Applicant[]; unread: Unread[] }> {
  const people: Applicant[] = [], unread: Unread[] = [], unsure = new Set<Applicant>();
  for (const [i, source] of sources.entries()) {
    const { file } = source;
    progress?.(i);
    // Cover letters name the employer's contact details, which everyone shares
    if (/cover[\s_-]*letter/i.test(baseName(file))) { unread.push({ file, reason: "cover letters are skipped" }); continue; }
    try {
      const found = await readDocument(source, readPdf), { text, author } = found;
      const contact = contactDetails(text), { name, sure } = guessName(file, text, contact.email);
      const person: Applicant = { id: file, name, ...contact, resume: text, resumeAuthor: author, profiles: ownProfiles(text, name, found.links) };
      people.push(person);
      if (!sure) unsure.add(person);
    } catch (error) {
      unread.push({ file, reason: (error as Error).message });
    }
  }
  // Two files with one email are often one person. A guessed name must not turn them into two.
  const uses = new Map<string, number>();
  const contacts = (p: Applicant) => [email(p.email), phone(p.phone), ...(p.profiles ?? []).map(profile)].filter((v) => v !== null);
  for (const p of people) for (const v of contacts(p)) uses.set(v, (uses.get(v) ?? 0) + 1);
  for (const p of unsure) if (contacts(p).some((v) => uses.get(v)! > 1)) p.name = "";
  return { people, unread };
}

/** Fill in resumes that a spreadsheet refers to by file name. `find` throws when it may not use a file. */
export async function fillResumes(people: Row[], find: (file: string) => Source, readPdf: PdfReader): Promise<Unread[]> {
  const unread: Unread[] = [];
  for (const person of people) {
    const file = person.resumeFile?.trim();
    if (!file || person.resume) continue;
    try {
      const found = await readDocument(find(file), readPdf);
      person.resume = found.text;
      person.resumeAuthor ??= found.author;
      person.profiles ??= ownProfiles(found.text, person.name, found.links);
    } catch (error) {
      unread.push({ file, reason: (error as Error).message });
    }
  }
  return unread;
}

/** Files that a spreadsheet names and that weren't next to it, but turned up in the pile. */
export const stillUnread = (unread: Unread[], people: Row[]): Unread[] => {
  const found = new Set(people.filter((p) => p.resume).map((p) => p.resumeFile?.trim()));
  return unread.filter((u) => !found.has(u.file));
};

/**
 * Give a pile of resumes to the people in a spreadsheet, by the file name in the spreadsheet or the email or phone in each resume.
 * A name alone never decides: two applicants can have the same one. It only settles which of
 * the people behind a shared email or phone a resume belongs to.
 */
export async function matchResumes(people: Row[], sources: Source[], readPdf: PdfReader, progress?: (done: number) => void): Promise<{ matched: number; unread: Unread[] }> {
  const { people: resumes, unread } = await readResumes(sources, readPdf, progress);
  const phoneOf = phoneBook([...people, ...resumes].flatMap((p) => phoneParts(p.phone)));
  const index = (keys: (p: Row) => (string | null)[]) => {
    const map = new Map<string, Row[]>();
    for (const p of people) for (const k of new Set(keys(p))) if (k) map.set(k, [...(map.get(k) ?? []), p]);
    return (p: Row) => [...new Set(keys(p).flatMap((k) => map.get(k ?? "") ?? []))];
  };
  const byEmail = index((p) => emails(p.email)), byPhone = index((p) => phoneParts(p.phone).map(phoneOf));
  // A file that the spreadsheet names, unless several files are called "resume.pdf"
  const fileName = (path: string | undefined) => path?.trim().split(/[\\/]/).at(-1)!.toLowerCase() ?? "";
  const byFile = index((p) => [fileName(p.resumeFile)]), files = new Map<string, number>();
  for (const s of sources) files.set(fileName(s.file), (files.get(fileName(s.file)) ?? 0) + 1);
  let matched = 0;
  for (const r of resumes) {
    const text = r.resume!, name = r.name || guessName(r.id, text, r.email).name;
    const listed = files.get(fileName(r.id)) === 1 ? byFile({ ...r, resumeFile: r.id }) : [];
    const found = [listed, byEmail(r), byPhone(r)].find((list) => list.length) ?? [];
    const named = found.length > 1 ? found.filter((p) => samePerson(p.name, name) === "yes") : found;
    // One person who applied twice, with one resume: it belongs to both applications
    const owners = named.length > 1 && !named.every((p) => samePerson(p.name, named[0]!.name) === "yes") ? [] : named;
    const open = owners.filter((p) => !p.resume);
    if (open.length) {
      for (const p of open) { p.resume = text; p.resumeAuthor ??= r.resumeAuthor; p.profiles ??= r.profiles; }
      matched++;
    } else unread.push({ file: r.id, reason: owners.length ? "its applicant already has another resume" : found.length ? "several applicants share its email or phone" : "nobody in the spreadsheet has its email or phone" });
  }
  return { matched, unread };
}

/** One line per reason, so a hundred scans don't fill the screen. File names and endings can hold control characters. */
export function unreadSummary(unread: Unread[], names = true): string {
  const reasons = new Map<string, string[]>();
  for (const u of unread) {
    const reason = clean(u.reason);
    if (!reasons.has(reason)) reasons.set(reason, []);
    reasons.get(reason)!.push(clean(u.file));
  }
  return ["Not checked:", ...[...reasons].map(([reason, files]) => `  ${reason} (${files.length})${names ? `: ${files.slice(0, 3).join(", ")}${files.length > 3 ? ", …" : ""}` : ""}`)].join("\n");
}
