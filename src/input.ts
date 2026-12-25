import { profile } from "./normalize.js";
import type { Applicant } from "./types.js";
import { readXlsx } from "./xlsx.js";

const SEPARATORS = [",", ";", "\t"];

/** RFC 4180: quoted fields, doubled quotes, line breaks inside quotes. */
export function parseCsv(text: string, separator?: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], field = "", quoted = false;
  // Excel can start a file with a line that names the separator
  const src = text.replace(/^\uFEFF/, "").replace(/^sep=.\r?\n/i, "");
  const first = src.slice(0, src.search(/\r?\n|$/));
  const sep = separator ?? SEPARATORS.toSorted((a, b) => first.split(b).length - first.split(a).length)[0]!;
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    if (quoted) {
      if (c !== '"') field += c;
      else if (src[i + 1] === '"') { field += '"'; i++; }
      else quoted = false;
    } else if (c === '"' && field === "") quoted = true;
    else if (c === sep) { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(field); rows.push(row); row = []; field = "";
    } else field += c;
  }
  if (quoted) throw new Error("The CSV ends inside a quoted field.");
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.some((f) => f.trim()));
}

const COLUMNS: Record<string, string[]> = {
  id: ["id", "applicantid", "applicationid", "candidateid"],
  name: ["name", "fullname", "candidatename", "applicantname", "candidate"],
  // Lever's word for the applicant. Next to a name, it is more likely someone else, such as an agent
  contact: ["contactname"],
  first: ["firstname", "first", "givenname", "candidatefirstname", "applicantfirstname"],
  last: ["lastname", "last", "surname", "familyname", "candidatelastname", "applicantlastname"],
  email: ["email", "emailaddress", "candidateemail", "applicantemail", "primaryemail", "personalemail", "emailhome", "emailwork", "emailother"],
  phone: ["phone", "phonenumber", "mobile", "telephone", "candidatephone", "applicantphone", "primaryphone", "mobilephone", "mobilenumber", "cellphone", "cell", "phonehome", "phonemobile", "phoneother"],
  resume: ["resume", "resumetext", "cv", "cvtext"],
  resumeFile: ["resumefile", "resumefilename", "resumepath", "cvfile", "cvfilename", "download"],
  resumeAuthor: ["resumeauthor", "author", "pdfauthor"],
  ip: ["ip", "ipaddress", "clientip", "sourceip"],
  device: ["device", "deviceid", "devicefingerprint", "fingerprint", "visitorid"],
  profiles: ["linkedin", "linkedinurl", "linkedinprofile", "linkedinprofileurl", "linkedinlink", "github", "githuburl", "githubprofile", "githubprofileurl", "githublink", "gitlab", "gitlaburl", "profiles", "socialprofiles", "socialmedia", "links", "profileurl", "website", "websites", "websitepersonal", "websiteportfolio", "websiteother"],
  references: ["references", "reference", "referencecontacts"],
};
const columnKey = (header: string) => header.toLowerCase().replace(/[^a-z]/g, "");
const FIELD = new Map(Object.entries(COLUMNS).flatMap(([field, names]) => names.map((n) => [n, field] as const)));
/** Words around the ones that matter, as in "What is your full name?" or "Email address (required)". */
const FILLER = new Set("what is your s the a please enter provide add share link url to of candidate candidates applicant applicants legal personal primary required optional".split(" "));

/** What a column holds. Words that aren't known, as in "Recruiter email" or "Work phone", mean it is something else. */
function fieldOf(header: string): string | undefined {
  const exact = FIELD.get(columnKey(header));
  if (exact) return exact;
  const words = (header.toLowerCase().match(/[a-z]+/g) ?? []).filter((w) => !FILLER.has(w)), key = words.join("");
  // "Email Address(es)", "Phones"
  return FIELD.get(key) ?? FIELD.get(key.replace(/e?s$/, "")) ?? FIELD.get(key.replace(/s$/, ""));
}

/** Exports can start with a title and a date. The headings are the first row that names people and something else. */
function headerRow(rows: string[][]): number {
  const named = (row: string[]) => { const f = new Set(row.map(fieldOf).filter(Boolean)); return f.size > 1 && ["name", "first", "last", "contact"].some((n) => f.has(n)); };
  return rows.slice(0, 20).findIndex(named);
}

/** Text of a cell, or of a list or an object in JSON, such as [{ value: "ada@example.com", type: "home" }]. */
const textsOf = (v: unknown): string[] => Array.isArray(v) ? v.flatMap(textsOf)
  : typeof v === "object" && v !== null ? textsOf(["value", "email", "phone", "number", "url"].map((k) => (v as Fields)[k]).find((x) => typeof x === "string"))
  : v === undefined || v === null || !String(v).trim() ? [] : [String(v)];

/** "https://files.example.com/ada.pdf" and "ada.pdf" are not the text of a resume. */
const isLink = (cell: string) => cell.length < 1000 && /https?:\/\//i.test(cell) && cell.split(/\s+/).length < 8;
const isFileName = (cell: string) => /^[^\r\n]{1,200}\.(?:pdf|docx?|odt|rtf|txt|pages)$/i.test(cell.trim());

type Fields = Record<string, unknown>;
/** An applicant as read from a spreadsheet, which may point to a resume file. */
export type Row = Applicant & { resumeFile?: string };

/** ATS exports often have reference objects. An email or phone identifies a person best. */
function referenceText(value: unknown): string {
  if (typeof value !== "object" || value === null) return String(value ?? "").trim();
  const v = value as Fields;
  const found = ["email", "phone", "name"].map((k) => v[k]).find((x) => typeof x === "string" && x.trim());
  return found ? String(found) : "";
}

function toApplicant(row: Fields): Row {
  const all = (field: string) => {
    const place = (h: string) => { const at = COLUMNS[field]!.indexOf(columnKey(h)); return at < 0 ? Infinity : at; };
    return Object.entries(row).filter(([h]) => fieldOf(h) === field).sort(([a], [b]) => { const x = place(a), y = place(b); return x === y ? 0 : x - y; }).map(([, v]) => v)
      .filter((v) => v !== undefined && v !== null && String(v).trim() !== "");
  };
  const raw = (field: string) => all(field)[0];
  const text = (field: string) => { const v = raw(field); return v === undefined || typeof v === "object" ? undefined : String(v); };
  const whole = text("name"), last = text("last");
  // Some exports have the columns "Name" and "Surname"
  const first = text("first") ?? (whole && last && !/\s/.test(whole.trim()) && !whole.includes(last) ? whole : undefined);
  const name = (whole && whole !== first ? whole : [first, last].filter(Boolean).join(" ")) || (text("contact") ?? "");
  const refs = all("references").flatMap((v) => (Array.isArray(v) ? v : typeof v === "string" ? v.split(/[;|\n]/) : [v])).map(referenceText).filter(Boolean);
  const profiles = all("profiles").flatMap(textsOf).flatMap((v) => v.split(/[\s,;|]+/)).filter((v) => profile(v));
  const every = (field: string) => [...new Set(all(field).flatMap(textsOf))].join("; ") || undefined;
  const resume = text("resume"), resumeFile = text("resumeFile") ?? (resume && !isLink(resume) && isFileName(resume) ? resume : undefined);
  return {
    id: text("id") ?? "", name, surname: last,
    email: every("email"), phone: every("phone"), resume: resume && !isLink(resume) && !isFileName(resume) ? resume : undefined, resumeAuthor: text("resumeAuthor"),
    ip: text("ip"), device: text("device"),
    ...(resumeFile && !isLink(resumeFile) ? { resumeFile } : {}),
    references: refs.length ? refs : undefined,
    ...(profiles.length ? { profiles } : {}),
  };
}

/** Read applicants from CSV, a JSON array, or JSON lines. */
export const parseInput = (text: string): Row[] => readTable(text).people;

/** The same, with the names of the columns that no check uses. */
export function readTable(input: string | string[][]): { people: Row[]; unused: string[] } {
  const text = typeof input === "string" ? input : "", start = text.replace(/^\uFEFF/, "").trimStart();
  let rows: Fields[];
  if (/^[[{]/.test(start)) {
    try {
      rows = (start.startsWith("[") ? JSON.parse(start) : start.split(/\r?\n/).filter((l) => l.trim()).map((l) => JSON.parse(l))) as Fields[];
    } catch {
      throw new Error("This JSON can't be read. It should be a list of applicants, [{…}, {…}], or one applicant per line.");
    }
  }
  else {
    let table = typeof input === "string" ? parseCsv(input) : input, at = headerRow(table);
    // A title above the headings doesn't show what separates the columns
    if (typeof input === "string") for (const separator of SEPARATORS) {
      if (at >= 0) break;
      try { const other = parseCsv(input, separator), found = headerRow(other); if (found >= 0) { table = other; at = found; } } catch { /* not this one */ }
    }
    const [header, ...body] = table.slice(Math.max(at, 0));
    if (!header) return { people: [], unused: [] };
    // The same header twice would keep only the last column
    const names = header.map((h, i) => { const before = header.slice(0, i).filter((x) => x === h).length; return before ? `${h} ${before + 1}` : h; });
    rows = body.map((r) => Object.fromEntries(names.map((h, i) => [h, r[i] ?? ""])));
  }
  const people = rows.map((row, i) => {
    if (typeof row !== "object" || row === null || Array.isArray(row)) throw new Error(`Applicant ${i + 1} is not an object.`);
    return toApplicant(row);
  });
  if (people.length && !people.some((p) => p.name)) throw new Error('No names found. Expected a "name" column, or "first name" and "last name".');
  // Every application needs its own id, also when the file repeats or omits them
  const hasIds = people.some((p) => p.id);
  const used = new Set<string>();
  people.forEach((p, i) => {
    const base = p.id || (hasIds ? `row ${i + 1}` : String(i + 1));
    let id = base;
    for (let k = 2; used.has(id); k++) id = `${base} (${k})`;
    used.add(id);
    p.id = id;
  });
  const links = (h: string) => { const cells = rows.map((r) => r[h]).filter((v) => typeof v === "string" && v.trim()) as string[]; return cells.length > 0 && cells.every(isLink); };
  const unused = [...new Set(rows.flatMap((r) => Object.keys(r)))].filter((h) => h.trim()).flatMap((h) => {
    const field = fieldOf(h);
    if (!field) return [h];
    // Nothing is downloaded: that would tell the hiring system, and the applicant's link could lead anywhere
    return /^resume(?:File)?$/.test(field) && links(h) ? [`${h} (it has links, not resumes)`] : [];
  });
  return { people, unused };
}

/** Read applicants from the bytes of a CSV, JSON or Excel file. `others` names Excel sheets that weren't read. */
export async function readTableFile(data: Uint8Array): Promise<{ people: Row[]; unused: string[]; others: string[] }> {
  if (data[0] === 0xd0 && data[1] === 0xcf) throw new Error("This Excel file is protected by a password, or in the old .xls format. Save it as .xlsx without a password.");
  if (data[0] !== 0x50 || data[1] !== 0x4b) return { ...readTable(decodeTable(data)), others: [] };
  let sheet;
  try {
    sheet = await readXlsx(data);
  } catch {
    throw new Error("This file can't be read as an Excel spreadsheet. Save it again as .xlsx, or as CSV UTF-8.");
  }
  return { ...readTable(sheet.rows), others: sheet.others };
}

/** Text of a spreadsheet. Guessing another encoding would misread names. */
export function decodeTable(data: Uint8Array): string {
  try {
    // Excel's "Unicode Text" says that it is UTF-16
    return new TextDecoder(data[0] === 0xff && data[1] === 0xfe ? "utf-16le" : "utf-8", { fatal: true }).decode(data);
  } catch {
    throw new Error('This file is not UTF-8, so names could be misread. In Excel, save it as "CSV UTF-8".');
  }
}
