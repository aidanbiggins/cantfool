import type { Applicant } from "./types.js";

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
  const text = (field: string) => { const v = raw(field); return v === undefined ? undefined : String(v); };
  const name = text("name") ?? [text("first"), text("last")].filter(Boolean).join(" ");
  const refs = all("references").flatMap((v) => (Array.isArray(v) ? v : typeof v === "string" ? v.split(/[;|\n]/) : [v])).map(referenceText).filter(Boolean);
  return {
    id: text("id") ?? "", name, surname: text("last"),
    email: text("email"), phone: text("phone"), resume: text("resume"), resumeAuthor: text("resumeAuthor"),
    ip: text("ip"), device: text("device"),
    ...(text("resumeFile") ? { resumeFile: text("resumeFile") } : {}),
    references: refs.length ? refs : undefined,
  };
}

/** Read applicants from CSV, a JSON array, or JSON lines. */
export const parseInput = (text: string): Row[] => readTable(text).people;

/** The same, with the names of the columns that no check uses. */
export function readTable(text: string): { people: Row[]; unused: string[] } {
  const start = text.replace(/^\uFEFF/, "").trimStart();
  let rows: Fields[];
  if (start.startsWith("[")) rows = JSON.parse(start) as Fields[];
  else if (start.startsWith("{")) rows = start.split(/\r?\n/).filter((l) => l.trim()).map((l) => JSON.parse(l) as Fields);
  else {
    const [header, ...body] = parseCsv(text);
    if (!header) return { people: [], unused: [] };
    rows = body.map((r) => Object.fromEntries(header.map((h, i) => [h, r[i] ?? ""])));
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
  const unused = [...new Set(rows.flatMap((r) => Object.keys(r)))].filter((h) => h.trim() && !known.has(columnKey(h)));
  return { people, unused };
}

/** Text of a spreadsheet. Guessing another encoding would misread names. */
export function decodeTable(data: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(data);
  } catch {
    throw new Error('This file is not UTF-8, so names could be misread. In Excel, save it as "CSV UTF-8".');
  }
}
