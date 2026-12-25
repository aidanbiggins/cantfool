import { label, sumOf } from "./explain.js";
import type { Result } from "./types.js";

/**
 * The same result without anything that says who it is about: no names, ids, file
 * names, shared values or resume text. What is left is who is tied to whom, and how.
 */
export function redact(r: Result): Result {
  const numbers = new Map<string, string>();
  const number = (id: string) => numbers.get(id) ?? (numbers.set(id, String(numbers.size + 1)), numbers.get(id)!);
  return {
    ...r,
    groups: r.groups.map((g) => ({
      ...g,
      members: g.members.map((m) => ({ ...m, id: number(m.id), person: number(m.person), name: `Applicant ${number(m.person)}` })),
      evidence: g.evidence.map((e) => ({
        kind: e.kind, points: e.points, key: e.key, detail: e.kind === "resume" ? e.detail : "hidden", applicants: e.applicants.map(number),
      })),
    })),
    repeats: r.repeats.map((p) => { const ids = p.applicants.map(number); return { name: `Applicant ${ids[0]}`, applicants: ids }; }),
  };
}

/** Applicants write these values, and a spreadsheet runs a cell that starts like a formula. */
const cell = (value: string) => {
  const safe = /^[\s]*[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",;\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

/** One line per person in a group, for a spreadsheet. */
export function renderCsv(r: Result): string {
  const rows = r.groups.flatMap((g) => g.members.map((m) => [
    g.id, m.name, m.id, m.strength, sumOf(m), m.reason ?? "",
    g.evidence.filter((e) => e.applicants.includes(m.id)).map((e) => `${label(e)} (${e.detail})`).join("; "),
  ]));
  const header = ["Group", "Applicant", "ID", "Evidence", "Points", "Why limited", "Shared with the group"];
  // The mark at the start makes Excel read it as UTF-8
  return `\uFEFF${[header, ...rows].map((row) => row.map(cell).join(",")).join("\r\n")}\r\n`;
}
