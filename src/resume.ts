import { readDocx } from "./docx.js";
import type { Row } from "./input.js";
import { email, fold, nameTokens, phone } from "./normalize.js";
import type { Applicant } from "./types.js";

const MAX_FILE = 25_000_000;
const MAX_TEXT = 10_000_000;
/** Less text than this is a scan or a photo, not a resume. */
const MIN_CHARS = 80;

export interface Unread { file: string; reason: string }
export interface ResumeText { text: string; author?: string }
/** A resume file, on disk or dropped on a web page. */
export interface Source { file: string; size: number; bytes(): Promise<Uint8Array> }
export type PdfReader = (data: Uint8Array) => Promise<ResumeText>;

const baseName = (file: string) => file.split(/[\\/]/).at(-1)!;
const extension = (file: string) => baseName(file).match(/(?<=.)\.[^.]*$/)?.[0] ?? "";

/** Text and author of a PDF, Word or text file. Throws with a reason when it can't be read. */
export async function readDocument(source: Source, readPdf: PdfReader): Promise<ResumeText> {
  if (source.size > MAX_FILE) throw new Error("larger than 25 MB");
  const type = extension(source.file).toLowerCase();
  let found: ResumeText;
  if (type === ".txt" || type === ".md") {
    const data = await source.bytes();
    found = { text: new TextDecoder(data[0] === 0xff && data[1] === 0xfe ? "utf-16le" : "utf-8").decode(data).slice(0, MAX_TEXT) };
  } else if (type === ".pdf" || type === ".docx") {
    const data = await source.bytes();
    try {
      found = await (type === ".pdf" ? readPdf : readDocx)(data);
    } catch (error) {
      throw error instanceof TimeoutError ? error : new Error("damaged or protected by a password");
    }
  } else throw new Error(type === ".doc" ? "old Word files are not supported, save them as .docx" : `${type || "nameless"} files are not supported`);
  if (found.text.replace(/\s/g, "").length < MIN_CHARS) throw new Error("has almost no text, so it may be a scan");
  // Some fonts don't say which letters they draw, so the text comes out as control characters
  if ((found.text.match(/[\0-\x08\x0e-\x1f\ufffd\ue000-\uf8ff]/g)?.length ?? 0) > found.text.length / 5) throw new Error("its text is stored in a way that can't be read");
  return found;
}
export class TimeoutError extends Error {}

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

/** One applicant per resume. */
export async function readResumes(sources: Source[], readPdf: PdfReader, progress?: (done: number) => void): Promise<{ people: Applicant[]; unread: Unread[] }> {
  const people: Applicant[] = [], unread: Unread[] = [], unsure = new Set<Applicant>();
  for (const [i, source] of sources.entries()) {
    const { file } = source;
    progress?.(i);
    // Cover letters name the employer's contact details, which everyone shares
    if (/cover[\s_-]*letter/i.test(baseName(file))) { unread.push({ file, reason: "cover letters are skipped" }); continue; }
    try {
      const { text, author } = await readDocument(source, readPdf);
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

/** Fill in resumes that a spreadsheet refers to by file name. `find` throws when it may not use a file. */
export async function fillResumes(people: Row[], find: (file: string) => Source, readPdf: PdfReader): Promise<Unread[]> {
  const unread: Unread[] = [];
  for (const person of people) {
    const file = person.resumeFile?.trim();
    if (!file || person.resume) continue;
    try {
      const { text, author } = await readDocument(find(file), readPdf);
      person.resume = text;
      person.resumeAuthor ??= author;
    } catch (error) {
      unread.push({ file, reason: (error as Error).message });
    }
  }
  return unread;
}

/** One line per reason, so a hundred scans don't fill the screen. */
export function unreadSummary(unread: Unread[]): string {
  const reasons = new Map<string, string[]>();
  for (const { file, reason } of unread) reasons.set(reason, [...(reasons.get(reason) ?? []), file]);
  return ["Not read, so not checked:", ...[...reasons].map(([reason, files]) => `  ${reason} (${files.length}): ${files.slice(0, 3).join(", ")}${files.length > 3 ? ", …" : ""}`)].join("\n");
}
