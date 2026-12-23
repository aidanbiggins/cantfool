import { findGroups } from "./detect.js";
import { INNOCENT, RINGS, benchmarkPopulation, type Labelled } from "./synthetic.js";

/** Seeds 1-99 are for tuning. Published numbers use seeds nobody tuned on. */
export const PUBLISHED_SEEDS = Array.from({ length: 20 }, (_, i) => 2001 + i);

interface Tally { tp: number; fp: number; fn: number }
export interface Score { precision: number; recall: number; low: { precision: number; recall: number } }
export interface BenchResult {
  populations: number; applicants: number; inRings: number;
  strong: Score; any: Score; exact: Score;
  rings: { name: string; note: string; people: number; strong: number; limited: number }[];
  innocent: { name: string; note: string; people: number; strong: number; limited: number }[];
}

/** What a spreadsheet gives you: flag anyone whose email, phone or device appears twice. */
function exactMatches(people: Labelled[]): Set<string> {
  const flagged = new Set<string>();
  for (const field of ["email", "phone", "device"] as const) {
    const by = new Map<string, Labelled[]>();
    for (const p of people) { const v = p[field]; if (v) by.set(v, [...(by.get(v) ?? []), p]); }
    for (const list of by.values()) if (new Set(list.map((p) => p.name)).size > 1) for (const p of list) flagged.add(p.id);
  }
  return flagged;
}

const rates = (t: Tally) => ({ precision: t.tp + t.fp ? t.tp / (t.tp + t.fp) : 1, recall: t.tp + t.fn ? t.tp / (t.tp + t.fn) : 1 });

function score(tallies: Tally[]): Score {
  const sum = tallies.reduce((a, b) => ({ tp: a.tp + b.tp, fp: a.fp + b.fp, fn: a.fn + b.fn }));
  const each = tallies.map(rates);
  return { ...rates(sum), low: { precision: Math.min(...each.map((e) => e.precision)), recall: Math.min(...each.map((e) => e.recall)) } };
}

export function runBenchmark(seeds: number[] = PUBLISHED_SEEDS): BenchResult {
  const scenarios = new Map<string, { people: number; strong: number; limited: number }>();
  const tallies: Record<"strong" | "any" | "exact", Tally[]> = { strong: [], any: [], exact: [] };
  let applicants = 0, inRings = 0;
  for (const seed of seeds) {
    const people = benchmarkPopulation(seed);
    applicants += people.length;
    // The detector never sees the labels
    const result = findGroups(people.map(({ ring: _ring, scenario: _scenario, ...applicant }) => applicant));
    const strong = new Set<string>(), any = new Set<string>();
    for (const g of result.groups) for (const m of g.members) { any.add(m.id); if (m.strength === "strong") strong.add(m.id); }
    const count = (flagged: Set<string>): Tally => {
      const t = { tp: 0, fp: 0, fn: 0 };
      for (const p of people) { if (flagged.has(p.id)) { if (p.ring) t.tp++; else t.fp++; } else if (p.ring) t.fn++; }
      return t;
    };
    tallies.strong.push(count(strong)); tallies.any.push(count(any)); tallies.exact.push(count(exactMatches(people)));
    for (const p of people) {
      if (p.ring) inRings++;
      const s = scenarios.get(p.scenario) ?? { people: 0, strong: 0, limited: 0 };
      s.people++;
      if (strong.has(p.id)) s.strong++; else if (any.has(p.id)) s.limited++;
      scenarios.set(p.scenario, s);
    }
  }
  const rows = (names: [string, string][]) => names.map(([name, note]) => ({ name, note, ...scenarios.get(name)! }));
  return {
    populations: seeds.length, applicants, inRings,
    strong: score(tallies.strong), any: score(tallies.any), exact: score(tallies.exact),
    rings: rows([...Object.entries(RINGS).map(([k, v]): [string, string] => [k, v.note]), ["Ring that copied a stranger", "One device; resume lifted from a real applicant"]]),
    innocent: rows([...Object.entries(INNOCENT).map(([k, v]): [string, string] => [k, v.note]), ["Ordinary applicant", "No connection to anyone"]]),
  };
}

const pct = (x: number) => `${Math.round(x * 100)}%`;

export function benchMarkdown(b: BenchResult): string {
  const line = (label: string, s: Score) => `| ${label} | ${pct(s.precision)} | ${pct(s.recall)} | ${pct(s.low.precision)} / ${pct(s.low.recall)} |`;
  const table = (rows: BenchResult["rings"]) => rows.map((r) => `| ${r.name} | ${r.note} | ${pct(r.strong / r.people)} | ${pct(r.limited / r.people)} | ${pct(1 - (r.strong + r.limited) / r.people)} |`).join("\n");
  return `${b.populations} synthetic populations, ${b.applicants.toLocaleString("en-US")} applicants, ${b.inRings.toLocaleString("en-US")} of them in rings.

| What counts as flagged | Precision | Recall | Worst population (precision / recall) |
|---|---|---|---|
${line("**Strong evidence**", b.strong)}
${line("Strong or limited evidence", b.any)}
${line("Baseline: same email, phone or device", b.exact)}

### Coordinated groups

| Scenario | What they share | Strong | Limited | Missed |
|---|---|---|---|---|
${table(b.rings)}

### Innocent people

| Scenario | What they share | Strong (wrong) | Limited | Not flagged |
|---|---|---|---|---|
${table(b.innocent)}
`;
}
