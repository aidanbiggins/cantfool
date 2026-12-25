import { counted, headcount, headline, label, notChecked, rowsOf, totalOf } from "./explain.js";
import { clean } from "./normalize.js";
import type { Group, Result } from "./types.js";

const paint = (on: boolean) => (code: number, s: string) => (on ? `\x1b[${code}m${s}\x1b[0m` : s);
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

function wrap(text: string, width: number, indent: string): string {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(" ")) {
    if (line && line.length + word.length + 1 > width) { lines.push(line); line = word; }
    else line = line ? `${line} ${word}` : word;
  }
  return [...lines, line].join(`\n${indent}`);
}

function groupText(g: Group, c: ReturnType<typeof paint>): string {
  const out = [c(1, `${g.id}  ${headline(g)}`), ""];
  const evidence = g.evidence.slice(0, 10);
  const width = Math.max(...g.members.map((m) => m.name.length), 4);
  // One column per piece of evidence: a filled dot means "this ties them in"
  const col = (i: number) => String.fromCharCode(97 + i);
  out.push(`  ${" ".repeat(width)}  ${c(2, evidence.map((_, i) => col(i)).join(" "))}`);
  const rows = rowsOf(g);
  for (const { ids, member: m } of rows.slice(0, 30)) {
    const dots = evidence.map((e) => (e.applicants.includes(m.id) ? "●" : c(2, "·"))).join(" ");
    out.push(`  ${m.name.padEnd(width)}  ${dots}  ${c(2, `${ids.slice(0, 5).map(clean).join(", ")}${ids.length > 5 ? ` and ${ids.length - 5} more` : ""}  ${plural(totalOf(m), "point")}`)}${m.strength === "limited" && g.strength === "strong" ? c(33, `  limited: ${m.reason}`) : ""}`);
  }
  if (rows.length > 30) out.push(c(2, `  … and ${rows.length - 30} more`));
  out.push("");
  evidence.forEach((e, i) => {
    out.push(`  ${c(2, col(i))}  ${label(e)} ${c(2, `(${e.detail}, ${plural(headcount(g, e.applicants), "applicant")})`)}`);
    if (e.example) out.push(...e.example.map((l) => c(2, `       “${wrap(l, 84, "        ")}”`)));
  });
  if (g.evidence.length > 10) out.push(c(2, `  … and ${g.evidence.length - 10} more pieces of evidence`));
  const reasons = g.strength === "limited" ? [...new Set(g.members.map((m) => m.reason))] : [];
  if (reasons.length) out.push("", `  ${wrap(`Limited: ${reasons.join("; or ")}.`, 88, "  ")}`);
  out.push("", `  Rule out first:`, ...g.consider.map((x) => `  - ${wrap(x, 88, "    ")}`), "");
  return out.join("\n");
}

export function renderText(r: Result, color: boolean): string {
  const c = paint(color);
  const strong = r.groups.filter((g) => g.strength === "strong");
  const limited = r.groups.filter((g) => g.strength === "limited");
  const out = ["", c(1, `${counted(r)} checked`)];
  if (notChecked(r)) out.push(c(33, notChecked(r)));
  out.push("");
  if (strong.length) out.push(c(4, "Strong evidence: two or more independent kinds"), "", ...strong.map((g) => groupText(g, c)));
  if (limited.length) out.push(c(4, "Limited evidence: worth a question, not a finding"), "", ...limited.map((g) => groupText(g, c)));
  if (!r.groups.length) out.push("No connected applicants found. That is not proof that every applicant is genuine.", "");
  if (r.repeats.length) out.push(`${plural(r.repeats.length, "person")} applied more than once: ${r.repeats.slice(0, 5).map((p) => `${p.name} (${p.applicants.map(clean).join(", ")})`).join("; ")}${r.repeats.length > 5 ? "; …" : ""}`.replace("persons applied", "people applied"), "");
  out.push(c(2, "A connection is a reason to talk to someone, never a reason to reject them."), "");
  return out.join("\n");
}
