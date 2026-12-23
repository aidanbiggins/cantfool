import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { findGroups } from "../src/detect.js";
import { Random, World, disguise, newCv, writeCv } from "../src/synthetic.js";
import type { Applicant } from "../src/types.js";

let n = 0;
const person = (name: string, rest: Partial<Applicant> = {}): Applicant => ({ id: `t${++n}`, name, ...rest });
const strong = (people: Applicant[], ignore?: string[]) =>
  findGroups(people, { ignore }).groups.flatMap((g) => g.members.filter((m) => m.strength === "strong").map((m) => m.name));
const connected = (people: Applicant[]) => findGroups(people).groups.flatMap((g) => g.members.map((m) => m.name));

describe("strong evidence", () => {
  it("needs two independent kinds", () => {
    const one = { device: "abcd1234", ip: "8.8.4.4" };
    assert.deepEqual(strong([person("Ada Vance", one), person("Paul Ruiz", one)]), []);
    const two = { ...one, phone: "+1 415 555 0142" };
    assert.equal(strong(["Ada Vance", "Paul Ruiz", "Rita Moss"].map((name) => person(name, two))).length, 3);
  });

  it("does not count email and phone as two kinds", () => {
    const both = { email: "x@example.com", phone: "415 555 0142" };
    assert.deepEqual(strong([person("Ada Vance", both), person("Paul Ruiz", both)]), []);
  });

  it("leaves the person whose resume was copied in the limited tier", () => {
    const r = new Random(5), cv = newCv(r), device = "farm-laptop-1";
    const victim = person("Lena Brook", { resume: writeCv(cv, { name: "Lena Brook" }) });
    const ring = ["Omar Vance", "Rita Moss", "Sven Holt"].map((name) => person(name, { device, resume: writeCv(disguise(r, cv, 0.2, 0.2), { name }) }));
    const [group] = findGroups([victim, ...ring]).groups;
    assert.equal(group?.strength, "strong");
    assert.equal(group?.members.find((m) => m.name === "Lena Brook")?.strength, "limited");
    assert.equal(group?.members.filter((m) => m.strength === "strong").length, 3);
  });
});

describe("innocent connections", () => {
  it("does not treat what a couple shares at home as independent evidence", () => {
    const home = { ip: "8.8.4.4", device: "family-laptop", phone: "415 555 0142" };
    assert.deepEqual(strong([person("Ada Vance", home), person("Paul Ruiz", home)]), []);
    assert.equal(connected([person("Ada Vance", home), person("Paul Ruiz", home)]).length, 2);
    const resume = writeCv(newCv(new Random(9)), { name: "" });
    assert.equal(strong([person("Ada Vance", { ...home, resume }), person("Paul Ruiz", { ...home, resume })]).length, 2);
  });

  it("does not connect strangers through a crowded network", () => {
    const w = new World(new Random(3));
    assert.deepEqual(connected(Array.from({ length: 15 }, () => person(w.name(), { ip: "8.8.4.4", resumeAuthor: "Bayview Careers" }))), []);
  });

  it("does not flag relatives, unless they share a resume", () => {
    const home = { ip: "8.8.4.4", device: "family-laptop", phone: "415 555 0142" };
    assert.deepEqual(connected([person("Ada Vance", home), person("Paul Vance", home)]), []);
    const cv = newCv(new Random(9));
    const copy = (name: string) => person(name, { ...home, resume: writeCv(cv, { name }) });
    assert.equal(strong([copy("Ada Vance"), copy("Paul Vance")]).length, 2);
  });

  it("treats repeat applications as one person", () => {
    const d = { device: "abcd1234", phone: "415 555 0142" };
    for (const [a, b] of [["José Muñoz", "Jose Munoz"], ["李 明", "明李"], ["Maria Garcia Lopez", "Maria Garcia"], ["J. Smith", "John Smith"], ["Иван Петров", "Петров Иван"]] as const) {
      const r = findGroups([person(a, d), person(b, d)]);
      assert.equal(r.groups.length, 0, a);
      assert.equal(r.repeats.length, 1, a);
    }
  });

  it("does not merge strangers who have the same name", () => {
    assert.equal(findGroups([person("Maria Garcia", { phone: "415 555 0142" }), person("Maria Garcia", { phone: "415 555 0199" })]).repeats.length, 0);
  });

  it("does not read one person's name in two scripts as two people", () => {
    const d = { email: "ming@example.com" };
    assert.equal(findGroups([person("李明", d), person("Li Ming", d)]).groups.length, 0);
  });

  it("still tells people apart in every script", () => {
    const d = { device: "abcd1234", phone: "415 555 0142" };
    for (const [a, b] of [["李明", "王伟"], ["Иван Петров", "Олег Сидоров"], ["प्रिया शर्मा", "राहुल वर्मा"]] as const) {
      assert.equal(connected([person(a, d), person(b, d)]).length, 2, a);
    }
  });

  it("ignores values the user vouches for", () => {
    const agency = { phone: "+1 (415) 555-0142", ip: "8.8.4.4", resumeAuthor: "Harbor Staffing", email: "jobs@agency.example.com" };
    const people = [person("Ada Vance", agency), person("Paul Ruiz", agency), person("Rita Moss", agency)];
    assert.equal(strong(people).length, 0, "one office explains all of it");
    assert.equal(connected(people).length, 3);
    assert.equal(findGroups(people, { ignore: ["415 555 0142", "agency.example.com"] }).groups.length, 0);
  });

  it("ignores placeholder values", () => {
    const junk = { email: "none@example.com", phone: "0000000000", device: "unknown", ip: "192.168.1.4", resumeAuthor: "Microsoft Office User", references: ["N/A"] };
    assert.deepEqual(connected([person("Ada Vance", junk), person("Paul Ruiz", junk)]), []);
  });
});

it("gives the same answer whatever order applicants arrive in", () => {
  const w = new World(new Random(11)), cv = newCv(w.r), device = w.device();
  const people = [...Array.from({ length: 5 }, () => w.add("ring", "r", { device, cv: disguise(w.r, cv, 0.3, 0.3) })), ...Array.from({ length: 20 }, () => w.add("x", null))];
  const summary = (list: Applicant[]) => findGroups(list).groups.map((g) => g.members.map((m) => `${m.id}${m.strength}`).sort());
  const base = summary(people);
  assert.equal(base.length, 1);
  for (let i = 0; i < 5; i++) assert.deepEqual(summary(w.r.sample(people, people.length)), base);
});

it("rejects duplicate ids", () => {
  assert.throws(() => findGroups([{ id: "1", name: "A B" }, { id: "1", name: "C D" }]), /Duplicate applicant id/);
});

it("does not call a few stock phrases a copied resume", () => {
  const stock = ["Executed test cases and reported found bugs via Jira", "Experience working with Mantis, Redmine, Testrail and Confluence", "Ambitious and eager to keep growing in my profession"];
  const own = [["Checked the checkout pages of a furniture shop before every release", "Kept the test plan for a bus ticket app up to date"], ["Tested printers and scanners in a hardware lab for two years", "Wrote the first smoke tests for a hospital booking site"]];
  assert.deepEqual(connected(own.map((lines, i) => person(["Ada Vance", "Paul Ruiz"][i]!, { resume: [...stock, ...lines].join("\n") }))), []);
  const heading = "W O R K  E X P E R I E N C E\nT E C H N I C A L  S K I L L S\nE D U C A T I O N  A N D  T R A I N I N G\nP E R S O N A L  D E T A I L S\nC E R T I F I C A T E S  A N D  A W A R D S";
  assert.deepEqual(connected(own.map((lines, i) => person(["Ada Vance", "Paul Ruiz"][i]!, { resume: `${heading}\n${lines.join("\n")}` }))), []);
});

it("does not call a couple a ring because a stranger used the same computer", () => {
  const pc = { device: "library-pc" }, both = { ...pc, phone: "415 555 0142" };
  assert.deepEqual(strong([person("Ada Vance", both), person("Paul Ruiz", both), person("Rita Moss", pc)]), []);
  assert.deepEqual(strong([person("Ada Vance", both), person("Paul Vance", both), person("Rita Moss", pc)]), []);
  assert.deepEqual(strong([person("Ada Vance", both), person("Paul Ruiz", both), person("Paul Ruiz", both)]), []);
  assert.equal(strong([person("Ada Vance", both), person("Paul Ruiz", both), person("Rita Moss", both)]).length, 3);
});
