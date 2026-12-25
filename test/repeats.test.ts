import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { findGroups } from "../src/detect.js";
import { rowsOf } from "../src/explain.js";
import { disguise, newCv, Random, World } from "../src/synthetic.js";
import type { Applicant } from "../src/types.js";

/** Everyone applies `times` times, listed person by person or mixed. */
function repeated(people: Applicant[], times: number, mixed: boolean): Applicant[] {
  const all = people.flatMap((a) => Array.from({ length: times }, (_, k) => ({ ...a, id: `${a.id}/${k}` })));
  if (!mixed) return all;
  const r = new Random(3), keys = new Map(all.map((a) => [a, r.int(0, 1e9)]));
  return all.sort((a, b) => keys.get(a)! - keys.get(b)!);
}
/** What a result says about each person, without how often they applied. */
const facts = (all: Applicant[]) => findGroups(all).groups.map((g) => ({
  strength: g.strength, rows: rowsOf(g).map(({ member: m }) => [m.name, m.strength, m.points]).sort(),
  evidence: g.evidence.map((e) => [e.kind, e.detail]).sort(),
}));

describe("applying many times changes nothing", () => {
  const shared: Applicant[] = ["Ada Vance", "Paul Ruiz", "Rita Moss"].map((name, i) => ({ id: `p${i}`, name, email: `p${i}@example.com`, phone: "415 555 0142", device: "d18a77c2" }));
  const g = new World(new Random(7)), cv = newCv(g.r);
  for (let i = 0; i < 4; i++) g.add("ring", "r", { cv: i ? disguise(g.r, cv, 0.2, 0.3) : cv });
  for (let i = 0; i < 20; i++) g.add("x", null);
  const copied = g.people.map(({ ring: _ring, scenario: _scenario, ...a }) => a);
  const same = copied.slice(0, 3).map((a) => ({ ...a, resume: copied[0]!.resume }));
  for (const [what, people] of Object.entries({ "a shared phone and device": shared, "a reworded resume": copied, "the same resume": same })) {
    for (const times of [2, 21, 70]) for (const mixed of [false, true]) it(`${what}, ${times} times${mixed ? ", mixed" : ""}`, () => {
      const once = facts(people), often = findGroups(repeated(people, times, mixed));
      assert.equal(once.length, 1);
      assert.deepEqual(facts(repeated(people, times, mixed)), once);
      assert.equal(often.groups[0]!.members.length, once[0]!.rows.length * times);
    });
  }
});
