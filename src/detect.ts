import * as norm from "./normalize.js";
import { findCopies, isUsable, readResume } from "./similarity.js";
import {
  FAMILY,
  type Applicant, type Evidence, type EvidenceKind, type Family, type Group, type Member,
  type Options, type Repeat, type Result, type ResumePair,
} from "./types.js";

/**
 * The whole scoring model. There is nothing learned and nothing hidden:
 *
 *  1. Two applicants are linked when their shared evidence adds up to LINK
 *     points. Each family counts once, at its highest value.
 *  2. Linked applicants form a group.
 *  3. A member is "strong" when at least two independent families, worth
 *     STRONG points together, tie them to the group, and one of them is
 *     contact details or a device or network. Resumes and references alone are
 *     not enough: anyone can copy both from a stranger. Nor is what one home or
 *     office shares. Otherwise "limited".
 */
export const POINTS: Record<EvidenceKind, number> = {
  email: 3, phone: 3, device: 3, resume: 3, profile: 3, ip: 1, author: 1, reference: 1,
};
export const LINK = 3;
export const STRONG = 4;
/** Share of matching lines for a copied resume (3 points) and a partly copied one (2). */
export const COPIED = 0.5;
export const PARTLY_COPIED = 0.35;
/**
 * An IP address, resume author or reference shared by more people than this is
 * a campus, a VPN exit or a career center, and says nothing about any of them.
 */
export const CROWD = 10;

/** Above this many people, link each to a few others instead of to everyone. */
const DENSE = 60;
const ANCHORS = 20;
/** Pairs of resumes to show per cluster. Thirty copies of one resume make 435. */
const MAX_PAIRS = 10;

function push<K, V>(map: Map<K, V[]>, key: K, value: V): void {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

class Sets {
  private parent: number[];
  constructor(n: number) { this.parent = Array.from({ length: n }, (_, i) => i); }
  find(i: number): number {
    while (this.parent[i] !== i) i = this.parent[i] = this.parent[this.parent[i]!]!;
    return i;
  }
  join(a: number, b: number): void { this.parent[this.find(b)] = this.find(a); }
  all(): number[][] {
    const out = new Map<number, number[]>();
    this.parent.forEach((_, i) => {
      const root = this.find(i);
      push(out, root, i);
    });
    return [...out.values()];
  }
}

export function findGroups(applicants: Applicant[], options: Options = {}): Result {
  const ids = new Set<string>();
  for (const a of applicants) {
    if (ids.has(a.id)) throw new Error(`Duplicate applicant id: ${norm.clean(a.id)}`);
    ids.add(a.id);
  }

  const ignored = new Set<string>();
  for (const raw of options.ignore ?? []) {
    const value = raw.trim().toLowerCase().replace(/^@/, "");
    for (const v of [value, norm.email(value), norm.phone(value), norm.ip(value), norm.author(value), norm.profile(value)]) if (v) ignored.add(v);
  }
  const phoneOf = norm.phoneBook([...applicants.flatMap((a) => norm.phoneParts(a.phone)), ...(options.ignore ?? [])]);
  for (const raw of options.ignore ?? []) {
    const number = phoneOf(raw);
    if (number) ignored.add(number);
  }
  const keep = (value: string | null) =>
    value && !ignored.has(value.toLowerCase()) && !ignored.has(value.split("@")[1] ?? "") ? value : null;

  const kept = (values: (string | null)[]) => [...new Set(values.filter((v): v is string => !!v))];
  const fields = applicants.map((a) => ({
    emails: kept(norm.emails(a.email).map(keep)),
    phones: kept(norm.phoneParts(a.phone).map((p) => keep(norm.phone(p)) && keep(phoneOf(p)))),
    device: keep(norm.device(a.device)),
    ip: keep(norm.ip(a.ip)),
    author: keep(norm.author(a.resumeAuthor)),
    references: kept((a.references ?? []).map((r) => keep(norm.reference(r)))),
    profiles: kept(profilesOf(a).map(keep)),
    lines: a.resume ? readResume(a.resume, a.name) : null,
  }));

  // Applicants by shared value
  const buckets: { kind: EvidenceKind; value: string; who: number[] }[] = [];
  const collect = (kind: EvidenceKind, values: (i: number) => (string | null)[]) => {
    const map = new Map<string, number[]>();
    applicants.forEach((_, i) => {
      for (const v of values(i)) if (v) push(map, v, i);
    });
    for (const [value, who] of map) if (who.length > 1) buckets.push({ kind, value, who });
  };
  collect("email", (i) => fields[i]!.emails);
  collect("phone", (i) => fields[i]!.phones);
  collect("device", (i) => [fields[i]!.device]);
  collect("ip", (i) => [fields[i]!.ip]);
  collect("author", (i) => [
    norm.samePerson(applicants[i]!.resumeAuthor ?? "", applicants[i]!.name) === "yes" ? null : fields[i]!.author,
  ]);
  collect("profile", (i) => fields[i]!.profiles);
  collect("reference", (i) => fields[i]!.references);
  // The same person applying twice is one person, and needs a shared detail to
  // prove it: two strangers can both be called Maria Garcia.
  const people = new Sets(applicants.length);
  const mergeIfSame = (a: number, b: number) => {
    if (norm.samePerson(applicants[a]!.name, applicants[b]!.name) === "yes") people.join(a, b);
  };
  for (const { kind, who } of buckets) {
    if (kind === "reference" || kind === "author") continue;
    if (who.length > DENSE) {
      const byName = new Map<string, number>();
      for (const i of who) {
        const name = norm.nameTokens(applicants[i]!.name).sort().join(" ");
        if (byName.has(name)) mergeIfSame(byName.get(name)!, i);
        else byName.set(name, i);
      }
      continue;
    }
    for (let x = 0; x < who.length; x++) for (let y = x + 1; y < who.length; y++) mergeIfSame(who[x]!, who[y]!);
  }
  const firstWith = new Map<string, number>();
  fields.forEach((f, i) => {
    if (!f.lines || !isUsable(f.lines)) return;
    const key = `${norm.nameTokens(applicants[i]!.name).sort().join(" ")}\n${f.lines.words.join(" ")}`, first = firstWith.get(key);
    if (first === undefined) firstWith.set(key, i); else mergeIfSame(first, i);
  });
  const first = new Map<number, number>();
  const owner = applicants.map((_, i) => { const p = people.find(i); if (!first.has(p)) first.set(p, i); return first.get(p)!; });
  const copies = findCopies(fields.map((f) => f.lines), PARTLY_COPIED, owner);
  for (const c of copies) mergeIfSame(c.a, c.b);
  const lead = new Map<number, number>();
  const person = applicants.map((_, i) => { const p = people.find(i); if (!lead.has(p)) lead.set(p, i); return lead.get(p)!; });
  const isSame = (a: number, b: number) => person[a] === person[b];
  const headcount = (who: number[]) => new Set(who.map((i) => person[i])).size;

  // One email, phone or profile under names that can't be compared may be one person
  const maybeSame = (a: number, b: number) => {
    const x = fields[a]!, y = fields[b]!;
    return (["emails", "phones", "profiles"] as const).some((k) => x[k].some((v) => y[k].includes(v))) &&
      norm.samePerson(applicants[a]!.name, applicants[b]!.name) === "unknown";
  };
  // 李明 and Li Ming with one email or phone probably are
  const twoScripts = (a: number, b: number) => norm.otherScript(applicants[a]!.name, applicants[b]!.name) && maybeSame(a, b);

  // Pairwise evidence between different people
  type Item = { points: number; evidence: Evidence };
  const pairs = new Map<number, Item[]>();
  const n = applicants.length;
  const add = (a: number, b: number, item: Item) => {
    const key = Math.min(a, b) * n + Math.max(a, b);
    push(pairs, key, item);
  };
  let keys = 0;
  for (const { kind, value, who: all } of buckets) {
    const count = headcount(all);
    if (count < 2) continue;
    if (POINTS[kind] === 1 && count > CROWD) continue;
    // Everyone's first application comes before anyone's second, so that the anchors are different people
    const met = new Set<number>(), again: number[] = [];
    const who = all.filter((i) => { const p = person[i]!; if (met.has(p)) { again.push(i); return false; } met.add(p); return true; }).concat(again);
    const evidence: Evidence = {
      kind, points: POINTS[kind], detail: norm.mask(kind, value), key: `${kind}-${++keys}`, applicants: [],
    };
    const anchors = who.length > DENSE ? ANCHORS : who.length;
    for (let x = 0; x < anchors; x++) {
      for (let y = x + 1; y < who.length; y++) {
        const a = who[x]!, b = who[y]!;
        if (isSame(a, b) || twoScripts(a, b) || ((FAMILY[kind] === "contact" || kind === "profile") && maybeSame(a, b))) continue;
        add(a, b, { points: evidence.points, evidence });
      }
    }
  }
  for (const { a, b, overlap, example, matched, lines } of copies) {
    if (isSame(a, b) || twoScripts(a, b)) continue;
    const points = overlap >= COPIED ? POINTS.resume : POINTS.resume - 1, percent = Math.round(overlap * 100);
    add(a, b, {
      points,
      evidence: {
        kind: "resume", points, detail: `${percent}% of lines match`, key: "", applicants: [], example,
        pairs: [{ applicants: [applicants[a]!.id, applicants[b]!.id], overlap: percent, matched, lines }],
      },
    });
  }

  const familyPoints = (items: Item[]): Map<Family, number> => {
    const best = new Map<Family, number>();
    const references = new Set<string>();
    for (const { points, evidence } of items) {
      const family = FAMILY[evidence.kind];
      if (family === "reference") references.add(evidence.key);
      else best.set(family, Math.max(best.get(family) ?? 0, points));
    }
    if (references.size) best.set("reference", Math.min(2, references.size));
    return best;
  };
  const total = (m: Map<Family, number>) => [...m.values()].reduce((a, b) => a + b, 0);

  const links = new Sets(n);
  const linked = new Map<number, Item[]>();
  for (const [key, items] of pairs) {
    if (total(familyPoints(items)) < LINK) continue;
    linked.set(key, items);
    links.join(Math.floor(key / n), key % n);
  }

  const byMember = new Map<number, { other: number; items: Item[] }[]>();
  const byGroup = new Map<number, [number, Item[]][]>();
  for (const [key, items] of linked) {
    const a = Math.floor(key / n), b = key % n;
    push(byMember, a, { other: b, items });
    push(byMember, b, { other: a, items });
    push(byGroup, links.find(a), [key, items]);
  }

  /** Why these ties are only limited evidence, or null when they are strong. */
  const weakness = (ties: { other: number; items: Item[] }[]): string | null => {
    const items = ties.flatMap((t) => t.items), best = familyPoints(items);
    // One home or one office explains a shared phone, network and resume author.
    // It takes something more: copied text, a shared reference, or the same three
    // or more people sharing both contact details and a device.
    const both = ties.filter((t) => t.items.some(({ evidence: e }) => e.kind === "device") && t.items.some(({ evidence: e }) => FAMILY[e.kind] === "contact"));
    // An agency can put its phone number and its recruiter's page on every resume, so a
    // shared page only counts here together with a device.
    const has = (...kinds: EvidenceKind[]) => items.some(({ evidence: e }) => kinds.includes(e.kind));
    const more = headcount(both.map((t) => t.other)) >= 2 || has("resume", "reference") || (has("profile") && has("device"));
    if (best.size < 2) return "only one kind of evidence";
    if (total(best) < STRONG) return `${total(best)} points, and strong evidence needs ${STRONG}`;
    if (!best.has("contact") && !best.has("connection")) return "a resume and references can be copied from a stranger";
    return more ? null : "one home or one office would explain all of it";
  };

  const places = new Map(applicants.map((a, i) => [a.id, person[i]!]));
  const personOf = (id: string) => places.get(id)!;
  const groups: Group[] = [];
  for (const who of links.all()) {
    if (who.length < 2) continue;
    const onlyKnows = (other: number, i: number) => byMember.get(other)!.every((t) => isSame(t.other, i));
    const members: Member[] = who.map((i) => {
      const all = byMember.get(i)!, sure = all.filter((t) => !maybeSame(i, t.other));
      // Ada's resume was copied by a ring, and she shares a laptop with her partner, whom nobody else here
      // is tied to. That laptop says nothing about the ring, so the two facts don't add up.
      const inside = sure.filter((t) => !onlyKnows(t.other, i));
      const strong = [inside, ...sure.map((t) => [t])].some((ties) => weakness(ties) === null);
      const points = familyPoints(all.flatMap((t) => t.items));
      return {
        id: applicants[i]!.id, person: applicants[person[i]!]!.id, name: norm.clean(applicants[i]!.name) || "(no name)", strength: strong ? "strong" : "limited",
        families: [...points.keys()], points: Object.fromEntries(points),
        ...(strong ? {} : { reason: weakness(all) ?? (sure.length < all.length ? "some of it may be one person under two names" : "it comes from people who aren't tied to each other") }),
      };
    });
    const evidence = mergeEvidence(applicants, who, byGroup.get(links.find(who[0]!))!, personOf);
    if (isHousehold(applicants, who, evidence, headcount(who))) continue;
    // One strong member has nobody to be strongly connected to
    if (headcount(who.filter((_, k) => members[k]!.strength === "strong")) < 2) for (const m of members) if (m.strength === "strong") { m.strength = "limited"; m.reason = "nobody else in this group has strong evidence"; }
    members.sort((a, b) => Number(b.strength === "strong") - Number(a.strength === "strong"));
    const strong = members.filter((m) => m.strength === "strong").length;
    groups.push({
      id: "", strength: strong >= 2 ? "strong" : "limited", members, evidence, consider: consider(evidence, headcount(who)),
    });
  }
  groups.sort((a, b) => Number(b.strength === "strong") - Number(a.strength === "strong") || b.members.length - a.members.length);
  groups.forEach((g, i) => (g.id = `G${i + 1}`));

  const repeats: Repeat[] = people.all().filter((p) => p.length > 1)
    .map((p) => ({ name: norm.clean(applicants[p[0]!]!.name), applicants: p.map((i) => applicants[i]!.id) }));

  const have = (f: (x: (typeof fields)[number]) => unknown) => fields.filter(f).length;
  return {
    applicants: n, groups, repeats,
    coverage: {
      email: have((f) => f.emails.length), phone: have((f) => f.phones.length), device: have((f) => f.device), ip: have((f) => f.ip),
      resume: have((f) => f.lines && isUsable(f.lines)), author: have((f) => f.author), profile: have((f) => f.profiles.length), reference: have((f) => f.references.length),
    },
  };
}

/** Someone who writes resumes may leave a link to their own page in each. */
function profilesOf(a: Applicant): string[] {
  const found = a.profiles ? a.profiles.map(norm.profile) : norm.ownProfiles(a.resume ?? "", a.name);
  const byWriter = (link: string) => norm.spells(link, a.resumeAuthor ?? "") && norm.samePerson(a.resumeAuthor!, a.name) !== "yes";
  return [...new Set(found)].filter((link): link is string => link !== null && !byWriter(link));
}

/** Relatives share phones, laptops and networks. They do not share resumes or profile pages. */
function isHousehold(applicants: Applicant[], who: number[], evidence: Evidence[], people: number): boolean {
  if (people > 3 || evidence.some((e) => e.kind === "resume" || e.kind === "profile")) return false;
  const [first, ...rest] = who.map((i) => norm.surnames(applicants[i]!.name, applicants[i]!.surname));
  return [...first!].some((name) => rest.every((names) => names.has(name)));
}

/** One entry per shared value; resume copies collapse into one entry per cluster. */
function mergeEvidence(applicants: Applicant[], who: number[], kept: [number, { evidence: Evidence }[]][], person: (id: string) => number): Evidence[] {
  const n = applicants.length;
  const byKey = new Map<string, { evidence: Evidence; who: Set<number> }>();
  const sets = new Sets(n);
  const overlaps: { a: number; pct: number; points: number; example?: [string, string]; pairs: ResumePair[] }[] = [];
  for (const [key, items] of kept) {
    const a = Math.floor(key / n), b = key % n;
    for (const { evidence } of items) {
      if (evidence.kind === "resume") {
        sets.join(a, b);
        overlaps.push({ a, pct: parseInt(evidence.detail, 10), points: evidence.points, example: evidence.example, pairs: evidence.pairs ?? [] });
        continue;
      }
      const entry = byKey.get(evidence.key) ?? { evidence, who: new Set<number>() };
      entry.who.add(a).add(b);
      byKey.set(evidence.key, entry);
    }
  }
  const out = [...byKey.values()].map(({ evidence, who: w }) => ({ ...evidence, applicants: [...w].map((i) => applicants[i]!.id) }));
  const clusters = new Map<number, { pcts: number[]; points: number; best: number; example?: [string, string]; pairs: ResumePair[] }>();
  for (const o of overlaps) {
    const c = clusters.get(sets.find(o.a)) ?? { pcts: [], points: 0, best: -1, pairs: [] };
    c.pairs.push(...o.pairs);
    c.pcts.push(o.pct);
    c.points = Math.max(c.points, o.points);
    if (o.pct > c.best) { c.best = o.pct; c.example = o.example; }
    clusters.set(sets.find(o.a), c);
  }
  for (const [root, { pcts, points, example, pairs }] of clusters) {
    const lo = pcts.reduce((x, y) => Math.min(x, y)), hi = pcts.reduce((x, y) => Math.max(x, y));
    out.push({
      kind: "resume", points, key: `resume-${root + 1}`,
      detail: `${lo === hi ? lo : `${lo}-${hi}`}% of lines match`,
      example, pairs: closest(pairs, person),
      applicants: who.filter((i) => sets.find(i) === root).map((i) => applicants[i]!.id),
    });
  }
  return out.sort((a, b) => b.points - a.points || b.applicants.length - a.applicants.length);
}

/** The closest pairs, starting with one for each person so that nobody is left out while there is room. */
function closest(pairs: ResumePair[], person: (id: string) => number): ResumePair[] {
  const two = new Set<string>(), shown = new Set<string>();
  const sorted = [...pairs].sort((a, b) => b.overlap - a.overlap || b.matched - a.matched).filter((p) => {
    // Two people who both applied five times have twenty-five pairs that say the same
    const key = p.applicants.map(person).sort((a, b) => a - b).join();
    return !two.has(key) && two.add(key);
  });
  const first = sorted.filter((p) => {
    const isNew = p.applicants.some((id) => !shown.has(String(person(id))));
    for (const id of p.applicants) shown.add(String(person(id)));
    return isNew;
  });
  const chosen = new Set([...first, ...sorted].slice(0, MAX_PAIRS));
  return sorted.filter((p) => chosen.has(p));
}

function consider(evidence: Evidence[], size: number): string[] {
  const has = (k: EvidenceKind) => evidence.some((e) => e.kind === k);
  const out: string[] = [];
  if (has("resume")) out.push("One of them may be the real author, and may not know their resume was copied.");
  if (has("author") || has("resume")) out.push("A resume writer or career program may have prepared these.");
  if (has("profile")) out.push("The profile link may belong to a resume writer, or be left over from a copied resume.");
  if (has("email") || has("phone") || has("profile")) out.push("One person may have applied under two names, for example after a marriage.");
  if (has("email") || has("phone")) out.push("A staffing agency may have applied for them. If so, add its details with --ignore.");
  const shared = has("device") || has("ip");
  if (size <= 3 && (shared || has("phone") || has("email"))) out.push("Partners, relatives or housemates may share a phone, laptop or network.");
  else if (shared) out.push("They may have used a shared computer, for example in a library.");
  if (has("reference")) out.push("Former colleagues often name the same manager.");
  return out;
}
