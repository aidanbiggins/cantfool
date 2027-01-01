import { clean, fold, nameTokens } from "./normalize.js";

/** Wording found in more resumes than this is boilerplate and loses weight. */
const COMMON = 10;
/** Compare a line with at most this many others that share a word pair. Enough to chain a large group together. */
const MAX_COMPARED = 60;
/** Far beyond any real resume. Applicants control this text. */
const MAX_CHARS = 60_000;
/** Two lines say the same thing when this much of their weighted wording agrees. */
const SAME_LINE = 0.4;
const MIN_WORDS = 6;
const MIN_LINES = 5;
/**
 * Fewer matching lines than this is not a copy, however short the resume. In real
 * resumes, strangers often share two or three: a certificate, a course project, a
 * stock phrase.
 */
const MIN_MATCHED = 4;
/** Shorter texts are too generic to compare even when identical. */
const MIN_TEXT = 15;
/** Matching lines to keep for the report. */
const MAX_SHOWN = 12;

export interface Resume { lines: Line[]; words: string[] }
/** Long enough to compare with others at all. */
export const isUsable = (r: Resume) => r.words.length >= MIN_TEXT;

export interface Line { text: string; words: string[] }

export interface Copy {
  a: number;
  b: number;
  /** Share of the shorter resume's lines that also appear in the other, 0-1. */
  overlap: number;
  matched: number;
  /** The clearest matching line, as written in each resume. */
  example: [string, string];
  /** The clearest matching lines, in the order of resume a. */
  lines: [string, string][];
}

const NO_SPACES = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u;

/** "2015-2019" has the shape of a phone number. It isn't compared, but the report must show it: the dates can be what differs. */
const YEARS = /^(?:(?:\d{1,2}[.\s-]+){0,2}(?:19|20)\d\d(?:[.\s-]+\d{1,2}(?!\d)){0,2}[\s.()-]*)+$/;
/** Stands for those years. No text contains it: it isn't a character */
const YEARS_HERE = "\uFDD0";

/**
 * Split a resume into statements. Short ones, such as headings, are left out.
 */
export function readResume(text: string, name: string): Resume {
  const resume = text.slice(0, MAX_CHARS).replace(/\p{Cf}|\uFDD0/gu, "");
  const years: string[] = [];
  const wrapped = /\p{Lu}/u.test(resume) ? /([\p{Ll},][ \t\uFDD0]*)\r?\n([ \t\uFDD0]*)(?=\p{Ll})/gu : /()()(?!)/g;
  const own = new Set(nameTokens(name));
  const statements = resume
    .replace(/[^\s@]{1,64}@[^\s@]{1,200}|https?:\/\/\S+|(?:www\.|linkedin\.com|github\.com)\S*|\+?\d[\d\s().-]{7,30}\d/g, (found) => { if (!YEARS.test(found)) return " "; years.push(found); return ` ${YEARS_HERE} `; })
    // Rejoin lines that a PDF wrapped in the middle of a sentence
    .replace(wrapped, "$1 $2")
    .split(/\r?\n|[•●▪◦‣]|(?<=[.;!?])\s+|[。；！？।]/u);
  const lines = new Map<string, Line>();
  const all: string[] = [];
  for (const statement of statements) {
    const written = statement.replace(/ ?\uFDD0 ?/g, () => years.shift()!);
    const words = (fold(statement).match(/[\p{L}\p{M}\p{N}+#]+/gu) ?? [])
      .flatMap((w) => (NO_SPACES.test(w) ? [...w] : [w]))
      .filter((w) => !own.has(w));
    all.push(...words);
    // Repeating a line adds nothing
    // "W O R K  E X P E R I E N C E" is one heading, not fourteen words
    if (words.filter((w) => w.length > 1 || NO_SPACES.test(w)).length < MIN_WORDS || lines.has(words.join(" "))) continue;
    lines.set(words.join(" "), { text: clean(written).slice(0, 300).replace(/^[-*–·]\s*/, ""), words });
  }
  return { lines: [...lines.values()], words: all };
}

/**
 * Describe each line by its nearby word pairs, as numbers: a few thousand resumes
 * have millions of them. Pairs survive small edits: swapping one word in fourteen
 * changes few of them.
 */
function pairIndex(lines: { doc: number; owner: number; line: Line }[]) {
  const wordIds = new Map<string, number>(), pairIds = new Map<number, number>();
  const pairs = lines.map(({ line }) => {
    const words = line.words.map((w) => {
      let id = wordIds.get(w);
      if (id === undefined) wordIds.set(w, (id = wordIds.size));
      return id;
    });
    const own = new Set<number>();
    for (let i = 0; i < words.length; i++) {
      for (let j = i + 1; j <= i + 3 && j < words.length; j++) {
        const key = words[i]! * 2 ** 26 + words[j]!;
        let id = pairIds.get(key);
        if (id === undefined) pairIds.set(key, (id = pairIds.size));
        own.add(id);
      }
    }
    return Uint32Array.from(own);
  });
  const size = pairIds.size, docs = new Uint32Array(size), last = new Int32Array(size).fill(-1);
  // Lines of one person follow each other here, so that counting people needs no lists
  for (const i of lines.map((_, i) => i).sort((a, b) => lines[a]!.owner - lines[b]!.owner)) {
    const { owner } = lines[i]!;
    for (const p of pairs[i]!) if (last[p] !== owner) { docs[p]!++; last[p] = owner; }
  }
  // The lines that contain pair p are where[start[p]] up to where[start[p + 1]]
  const start = new Uint32Array(size + 1);
  for (const own of pairs) for (const p of own) start[p + 1]!++;
  for (let p = 0; p < size; p++) start[p + 1]! += start[p]!;
  const where = new Uint32Array(start[size]!), next = start.slice();
  pairs.forEach((own, i) => { for (const p of own) where[next[p]!++] = i; });
  return { pairs, docs, start, where };
}

/**
 * Find resumes that reuse each other's lines, including lightly reworded ones.
 * `owner` says whose they are: wording isn't common because one person applied for ten jobs.
 */
export function findCopies(all: (Resume | null)[], minOverlap: number, owner: number[] = all.map((_, i) => i)): Copy[] {
  // One resume that a person sent with ten applications is compared once
  const sent = new Map<string, number>(), twins = new Map<number, number[]>(), round = new Map<number, number>();
  const turn = new Int32Array(all.length);
  const resumes = all.map((r, i) => {
    if (!r) return null;
    const key = `${owner[i]}\n${r.words.join(" ")}`, first = sent.get(key);
    if (first !== undefined) { twins.set(first, [...(twins.get(first) ?? []), i]); return null; }
    sent.set(key, i);
    turn[i] = round.get(owner[i]!) ?? 0;
    round.set(owner[i]!, turn[i]! + 1);
    return r;
  });
  const docs = resumes.map((r) => r?.lines ?? null);
  const copies: Copy[] = [];
  // Word-for-word copies, whatever their layout or length
  const exact = new Map<string, number>();
  resumes.forEach((r, i) => {
    if (!r || !isUsable(r)) return;
    const text = r.words.join(" ");
    const first = exact.get(text);
    if (first === undefined) exact.set(text, i);
    else {
      // Same words, but the years and the punctuation can differ: quote each from its own resume
      const theirs = new Map(resumes[first]!.lines.map((l) => [l.words.join(" "), l.text]));
      const quoted = r.lines.flatMap((l): [string, string][] => { const other = theirs.get(l.words.join(" ")); return other === undefined ? [] : [[other, l.text]]; });
      const start = text.slice(0, 200);
      if (quoted.length === 0) quoted.push([start, start]);
      copies.push({ a: first, b: i, overlap: 1, matched: Math.max(1, r.lines.length), example: quoted[0]!, lines: quoted.slice(0, MAX_SHOWN) });
    }
  });

  const lines: { doc: number; owner: number; line: Line }[] = [];
  // Only so many are compared, so everyone's first resume comes before anyone's second
  const order = docs.map((_, i) => i).sort((a, b) => turn[a]! - turn[b]! || a - b);
  for (const i of order) if ((docs[i]?.length ?? 0) >= MIN_LINES) for (const line of docs[i]!) lines.push({ doc: i, owner: owner[i]!, line });

  const { pairs, docs: docsWith, start, where } = pairIndex(lines);
  const linesWith = (p: number) => start[p + 1]! - start[p]!;
  const weight = (p: number) => Math.min(1, COMMON / docsWith[p]!);
  const mass = pairs.map((own) => own.reduce((sum, p) => sum + weight(p), 0));
  // A line everyone has, such as a template's opening paragraph, counts for little
  const importance = pairs.map((own, i) => mass[i]! / own.length);
  const total = new Map<number, number>();
  lines.forEach(({ doc }, i) => total.set(doc, (total.get(doc) ?? 0) + importance[i]!));

  const done = new Set(copies.map((c) => c.a * docs.length + c.b));
  const ties = new Set<number>();
  const seen = new Map<number, number>();
  const inOther = new Int32Array(docsWith.length).fill(-1);
  // One resume at a time, because most pairs of resumes share a line and few share many
  for (let i = 0; i < lines.length; ) {
    const a = lines[i]!.doc, best = new Map<number, Map<number, { score: number; other: number }>>();
    for (; lines[i]?.doc === a; i++) {
      seen.clear();
      // Everyday word pairs only matter for lines that have little else, such as
      // one that a hundred people copied. Skipping them otherwise keeps this fast.
      let rare = 0;
      for (const p of pairs[i]!) if (linesWith(p) <= MAX_COMPARED) rare++;
      const enoughRare = rare >= 4;
      for (const p of pairs[i]!) {
        const count = linesWith(p);
        if (count < 2 || (enoughRare && count > MAX_COMPARED)) continue;
        const w = weight(p), end = start[p]! + Math.min(count, MAX_COMPARED);
        for (let k = start[p]!; k < end; k++) {
          const j = where[k]!;
          if (lines[j]!.doc !== a) seen.set(j, (seen.get(j) ?? 0) + w);
        }
      }
      for (const [j, sum] of seen) {
        if (sum < mass[i]! * 0.12) continue;
        let shared = 0;
        for (const p of pairs[j]!) inOther[p] = j;
        for (const p of pairs[i]!) if (inOther[p] === j) shared += weight(p);
        const score = (2 * shared) / (mass[i]! + mass[j]!);
        if (score < SAME_LINE) continue;
        const b = lines[j]!.doc, matches = best.get(b) ?? new Map<number, { score: number; other: number }>();
        if ((matches.get(i)?.score ?? 0) < score) matches.set(i, { score, other: j });
        best.set(b, matches);
      }
    }
    for (const [b, matches] of best) {
      const ta = total.get(a)!, tb = total.get(b)!;
      // Judge from the shorter resume, once per pair
      if (ta > tb || (ta === tb && a > b && ties.has(b * docs.length + a))) continue;
      if (ta === tb) ties.add(a * docs.length + b);
      if (done.has(a * docs.length + b) || done.has(b * docs.length + a)) continue;
      let sum = 0;
      const shown: { m: number; value: number; pair: [string, string] }[] = [];
      for (const [m, { score, other }] of matches) {
        sum += importance[m]!;
        const pair: [string, string] = [lines[m]!.line.text, lines[other]!.line.text];
        // A long, reworded sentence shows more than a list or an identical line
        shown.push({ m, pair, value: (score + (pair[0] !== pair[1] ? 0.5 : 0)) * importance[m]! * Math.min(1, pairs[m]!.length / 30) });
      }
      const overlap = sum / ta;
      if (overlap < minOverlap || matches.size < MIN_MATCHED) continue;
      const clearest = shown.sort((x, y) => y.value - x.value).slice(0, MAX_SHOWN), example = clearest[0]!.pair;
      copies.push({ a, b, overlap: Math.min(1, overlap), matched: matches.size, example, lines: clearest.sort((x, y) => x.m - y.m).map((s) => s.pair) });
    }
  }
  // Every application is tied to the other person
  return copies.flatMap((c) => [c, ...(twins.get(c.a) ?? []).map((a) => ({ ...c, a })), ...(twins.get(c.b) ?? []).map((b) => ({ ...c, b }))]);
}
