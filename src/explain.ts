import type { Evidence, Family, Group, Member, Result } from "./types.js";

const LABEL: Record<Evidence["kind"], string> = {
  email: "Same email", phone: "Same phone", device: "Same device", ip: "Same network",
  resume: "Matching resumes", author: "Same resume author", profile: "Same online profile", reference: "Same reference",
};
export const label = (e: Evidence) => LABEL[e.kind];

export const FAMILY_LABEL: Record<Family, string> = {
  contact: "Contact details", connection: "Device and network", document: "Resume", reference: "References",
};

/** "Resume 3 + Device and network 3 = 6" */
export function sumOf(m: Member): string {
  const parts = Object.entries(m.points) as [Family, number][];
  return parts.map(([f, n]) => `${FAMILY_LABEL[f]} ${n}`).join(" + ") + (parts.length > 1 ? ` = ${totalOf(m)}` : "");
}
export const totalOf = (m: Member) => Object.values(m.points).reduce((a, b) => a + b, 0);

/** Two versions of one line, in pieces, with the words that differ marked. */
export function difference(a: string, b: string): [Piece[], Piece[]] {
  const x = a.split(/\s+/).slice(0, 80), y = b.split(/\s+/).slice(0, 80);
  const same = (i: number, j: number) => x[i]!.toLowerCase().replace(/[.,;:]+$/, "") === y[j]!.toLowerCase().replace(/[.,;:]+$/, "");
  // Longest common run of words, counted from the end
  const best = Array.from({ length: x.length + 1 }, () => new Array<number>(y.length + 1).fill(0));
  for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--) best[i]![j] = same(i, j) ? best[i + 1]![j + 1]! + 1 : Math.max(best[i + 1]![j]!, best[i]![j + 1]!);
  const left: Piece[] = [], right: Piece[] = [];
  const add = (list: Piece[], word: string, differs: boolean) => { const last = list.at(-1); if (last?.differs === differs) last.text += ` ${word}`; else list.push({ text: word, differs }); };
  let i = 0, j = 0;
  while (i < x.length || j < y.length) {
    if (i < x.length && j < y.length && same(i, j)) { add(left, x[i++]!, false); add(right, y[j++]!, false); }
    else if (j >= y.length || (i < x.length && best[i + 1]![j]! >= best[i]![j + 1]!)) add(left, x[i++]!, true);
    else add(right, y[j++]!, true);
  }
  return [left, right];
}
export interface Piece { text: string; differs: boolean }

const COLUMN: Record<string, string> = { author: "resume author", profile: "LinkedIn or GitHub profile", ip: "IP address" };

/** Checks that could not run on this input. Silence would read as "nothing found". */
export function notChecked(r: Result): string {
  const missing = Object.entries(r.coverage).filter(([, n]) => n === 0).map(([k]) => COLUMN[k] ?? k);
  return missing.length ? `Not checked, because the input has no usable values: ${missing.join(", ")}.` : "";
}

export function headline(g: Group): string {
  const strong = g.members.filter((m) => m.strength === "strong").length;
  if (g.strength === "strong") {
    const rest = g.members.length - strong;
    return `${strong} applicants tied together by independent evidence${rest ? `, ${rest} more by limited evidence` : ""}`;
  }
  return `${g.members.length} applicants connected by limited evidence`;
}
