import type { Evidence, Family, Group, Result } from "./types.js";

const LABEL: Record<Evidence["kind"], string> = {
  email: "Same email", phone: "Same phone", device: "Same device", ip: "Same network",
  resume: "Matching resumes", author: "Same resume author", reference: "Same reference",
};
export const label = (e: Evidence) => LABEL[e.kind];

export const FAMILY_LABEL: Record<Family, string> = {
  contact: "Contact details", connection: "Device and network", document: "Resume", reference: "References",
};

const COLUMN: Record<string, string> = { author: "resume author", ip: "IP address" };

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
