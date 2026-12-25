import type { Applicant } from "./types.js";
import { readXlsx } from "./xlsx.js";

/** RFC 4180: quoted fields, doubled quotes, line breaks inside quotes. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], field = "", quoted = false;
  // Excel can start a file with a line that names the separator
  const src = text.replace(/^\uFEFF/, "").replace(/^sep=.\r?\n/i, "");
  const first = src.slice(0, src.search(/\r?\n|$/));
  const sep = [",", ";", "\t"].sort((a, b) => first.split(b).length - first.split(a).length)[0]!;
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
  first: ["firstname", "first", "givenname", "candidatefirstname", "applicantfirstname"],
  last: ["lastname", "last", "surname", "familyname", "candidatelastname", "applicantlastname"],
  email: ["email", "emailaddress", "candidateemail", "applicantemail", "primaryemail", "personalemail"],
  phone: ["phone", "phonenumber", "mobile", "telephone", "candidatephone", "applicantphone", "primaryphone", "mobilephone", "mobilenumber", "cellphone", "cell"],
  resume: ["resume", "resumetext", "cv", "cvtext"],
  resumeFile: ["resumefile", "resumefilename", "resumepath", "cvfile", "cvfilename"],
  resumeAuthor: ["resumeauthor", "author", "pdfauthor"],
  ip: ["ip", "ipaddress", "clientip", "sourceip"],
  device: ["device", "deviceid", "devicefingerprint", "fingerprint", "visitorid"],
  profiles: ["linkedin", "linkedinurl", "linkedinprofile", "linkedinprofileurl", "linkedinlink", "github", "githuburl", "githubprofile", "githubprofileurl", "githublink", "gitlab", "gitlaburl", "profiles", "socialprofiles"],
  references: ["references", "reference", "referencecontacts"],
};
const columnKey = (header: string) => header.toLowerCase().replace(/[^a-z]/g, "");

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
  const all = (field: string) => COLUMNS[field]!.flatMap((k) => Object.entries(row).filter(([h]) => columnKey(h) === k).map(([, v]) => v))
    .filter((v) => v !== undefined && v !== null && String(v).trim() !== "");
  const raw = (field: string) => all(field)[0];
  const text = (field: string) => { const v = raw(field); return v === undefined || typeof v === "object" ? undefined : String(v); };
  const whole = text("name"), last = text("last");
  // Some exports have the columns "Name" and "Surname"
  const first = text("first") ?? (whole && last && !/\s/.test(whole.trim()) && !whole.includes(last) ? whole : undefined);
  const name = whole && whole !== first ? whole : [first, last].filter(Boolean).join(" ");
  const refs = all("references").flatMap((v) => (Array.isArray(v) ? v : typeof v === "string" ? v.split(/[;|\n]/) : [v])).map(referenceText).filter(Boolean);
  const profiles = all("profiles").flat().filter((v) => typeof v === "string") as string[];
  return {
    id: text("id") ?? "", name, surname: last,
    email: text("email"), phone: text("phone"), resume: text("resume"), resumeAuthor: text("resumeAuthor"),
    ip: text("ip"), device: text("device"),
    ...(text("resumeFile") ? { resumeFile: text("resumeFile") } : {}),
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
    const [header, ...body] = typeof input === "string" ? parseCsv(input) : input;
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
  const known = new Set(Object.values(COLUMNS).flat());
  // With "phone" and "mobile", one of them is used. Say so if the other has something else.
  const second = (h: string) => (["email", "phone"] as const).some((f) => COLUMNS[f]!.includes(columnKey(h)) &&
    rows.some((r, i) => String(r[h] ?? "").trim() && String(r[h]) !== people[i]![f]));
  const unused = [...new Set(rows.flatMap((r) => Object.keys(r)))].filter((h) => h.trim() && (!known.has(columnKey(h)) || second(h)));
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
    return new TextDecoder("utf-8", { fatal: true }).decode(data);
  } catch {
    throw new Error('This file is not UTF-8, so names could be misread. In Excel, save it as "CSV UTF-8".');
  }
}
