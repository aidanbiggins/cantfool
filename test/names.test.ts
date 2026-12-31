/** Real people write their own name in more than one way. */
import assert from "node:assert/strict";
import { it } from "node:test";
import { findGroups } from "../src/detect.js";
import { author, samePerson } from "../src/normalize.js";
import { newCv, Random, writeCv } from "../src/synthetic.js";

const cv = newCv(new Random(4));
const apply = (names: string[], resume = true) => findGroups(names.map((name, i) => ({
  id: String(i), name, phone: "415 555 0142", device: "family-laptop", ...(resume ? { resume: writeCv(cv, { name }) } : {}),
})));

it("one person under two spellings is one person", () => {
  for (const [a, b] of [
    ["Sam Vance", "Samuel Vance"], ["Kate Moss", "Katie Moss"], ["Vance, Bob", "Robert Vance"], ["Bill J. Holt", "William Holt"],
    ["Ada Vance, MBA", "Ada Vance"], ["Ada Vance, Ph.D., SHRM-CP", "Vance, Ada"], ["Ada Vance MBA", "Ada Vance, M.S."],
    ["Hiroyuki (Yuki) Tanaka", "Yuki Tanaka"], ['Rosalind "Roz" Webb', "Roz Webb"], ["Savannah Holt", "Savanah Holt"], ["Саша Петров", "Александр Петров"],
  ] as const) {
    const r = apply([a, b]);
    assert.equal(r.groups.length, 0, `${a} / ${b}`);
    assert.equal(r.repeats.length, 1, `${a} / ${b}`);
  }
});

it("similar names of different people stay different", () => {
  for (const [a, b] of [
    ["Sam Vance", "Samuel Ruiz"], ["Samuel Vance", "Samantha Vance"], ["Ada Frank", "Ada Francis"], ["Maria Vance", "Mario Vance"],
    ["Bob Vance", "Bill Vance"], ["Ada Vance, MBA", "Paul Ruiz, MBA"], ["Pham, Do", "Pham, Ma"], ["Ada Petersen", "Ada Peterson"], ["Sam V.", "Samuel Ruiz"],
  ] as const) assert.equal(samePerson(a, b), "no", `${a} / ${b}`);
  assert.equal(apply(["Ada Vance, MBA", "Paul Ruiz, MBA"]).groups[0]?.strength, "strong");
});

it("a credential does not hide a family name", () => {
  for (const pair of [["Ada Vance, MBA", "Paul Vance"], ["Ada Vance, Ph.D.", "Paul Vance, CPA"], ["Ada Vance", "Vance, Paul, MBA"]]) {
    assert.equal(apply(pair, false).groups.length, 0, pair.join(" / "));
  }
});

it("a person's own name in the resume file is not a shared author", () => {
  assert.equal(samePerson("VANCE,SAMUEL", "Sam Vance"), "yes");
  for (const software of ["Microsoft Word", "Adobe Acrobat", "WPS Office", "python-docx", "docx.js", "docx", "Un-named", "docx4j", "user1"]) assert.equal(author(software), null, software);
  // A random number, also when all of it is letters
  for (const id of ["3F2504E0-4F89-11D3-9A0C-0305E82C3301", "{3f2504e0-4f89-11d3-9a0c-0305e82c3301}", "dabefacd-abcd-abcd-abcd-abcdefabcdef"]) assert.equal(author(id), null, id);
  assert.equal(author("Gita Nash"), "gita nash");
});
