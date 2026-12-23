import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { findGroups } from "../src/detect.js";
import { readTable } from "../src/input.js";
import { device, email, reference } from "../src/normalize.js";
import { pageLines, type TextItem } from "../src/pdf.js";
import type { Applicant } from "../src/types.js";

// People who did nothing wrong, and input that must not turn them into a group
const RESUME = ["Rebuilt the billing service so invoices finish before midnight", "Moved nightly jobs from cron to a queue and ended the weekly page",
  "Wrote the runbook the on-call rotation still uses every single day", "Cut storage by a third by archiving old events into cold buckets",
  "Added rate limits to the public API after a long outage", "Trained six engineers on the new deployment process last spring"].join(".\n");
const run = (people: Partial<Applicant>[], ignore?: string[]) => findGroups(people.map((p, i) => ({ id: String(i), name: "", ...p })), { ignore });
const strong = (people: Partial<Applicant>[]) => run(people).groups.flatMap((g) => g.members.filter((m) => m.strength === "strong").map((m) => m.name));
const ring = ["Rita Moss", "Sven Holt", "Tina Webb"].map((name) => ({ name, device: "ring-laptop", resume: RESUME }));

describe("innocent people", () => {
  it("keeps someone whose resume was copied limited when they share a laptop at home", () => {
    for (const partner of ["Paul Ruiz", "Paul Vance"]) {
      assert.deepEqual(strong([...ring, { name: "Ada Vance", device: "home-laptop", resume: RESUME }, { name: partner, device: "home-laptop" }]).sort(), ["Rita Moss", "Sven Holt", "Tina Webb"]);
    }
  });

  it("does not add up two homes that are linked by one copied resume", () => {
    assert.deepEqual(strong([{ name: "Ada Vance", device: "home-1" }, { name: "Paul Ruiz", device: "home-1", resume: RESUME }, { name: "Rita Moss", device: "home-2", resume: RESUME }, { name: "Sven Holt", device: "home-2" }]), []);
  });

  it("does not count one person who applied twice as two strong members", () => {
    const ada = { name: "Ada Vance", device: "home-1", resume: RESUME };
    assert.deepEqual(strong([ada, ada, { name: "Rita Moss", resume: RESUME }, { name: "Paul Ruiz", device: "home-1" }]), []);
  });

  it("does not link one person who writes their name in two scripts", () => {
    const same = { email: "li@example.com", device: "d18a77", resume: RESUME, references: ["boss@example.com"] };
    assert.equal(run([{ name: "李明", ...same }, { name: "Li Ming", ...same }]).groups.length, 0);
  });

  it("never calls it strong when the names are missing, but still shows the connection", () => {
    const same = { phone: "415 555 0142", device: "d18a77", resume: RESUME };
    const [group] = run([{ name: "", ...same }, { name: "Ada Vance", ...same }]).groups;
    assert.equal(group?.strength, "limited");
  });

  it("does not mistake a type of device for one device", () => {
    for (const device of ["Desktop", "iPhone 15 Pro", "Windows 11", "Mozilla/5.0 (Macintosh)", "[object Object]", "1.23457E+14"]) {
      assert.equal(run([{ name: "Ada Vance", device }, { name: "Paul Ruiz", device }]).groups.length, 0, device);
    }
    assert.equal(run([{ name: "Ada Vance", device: "12e45678" }, { name: "Paul Ruiz", device: "12e45678" }]).groups.length, 1);
  });

  it("does not mistake a remark for a reference", () => {
    for (const text of ["See resume", "Attached", "please see attached CV"]) assert.equal(reference(text), null, text);
    assert.equal(reference("Resa Cvetko"), "resa cvetko");
    assert.equal(reference("C. V. Raman"), "c v raman");
  });
});

describe("input that hides a connection", () => {
  it("ignores a phone number in either format", () => {
    for (const [have, ignore] of [["+44 7911 123456", "07911 123456"], ["07911 123456", "+44 7911 123456"]] as const) {
      const people = [{ name: "Ada Vance", phone: have }, { name: "Paul Ruiz", phone: have }];
      assert.equal(run(people).groups.length, 1);
      assert.equal(run(people, [ignore]).groups.length, 0);
    }
  });

  it("ignores only what it was told to ignore", () => {
    const people = ["Ada Vance", "Paul Ruiz", "Rita Moss"].map((name) => ({ name, phone: "415 555 0142", device: "d18a77", email: `${name[0]}@agency.example` }));
    for (const ignore of ["unrelated.example", "someone@unrelated.example", "agency.example", "", " "]) assert.equal(run(people, [ignore]).groups[0]?.strength, "strong", ignore);
  });

  it("is not slowed down by a hostile device name", () => {
    const start = performance.now();
    for (const bad of [`pc${"1".repeat(5_000)}x`, `pc${"1.".repeat(40)}x`, `${"mac ".repeat(1_000)}`]) device(bad);
    assert.ok(performance.now() - start < 500);
  });

  it("does not reveal a masked phone number", () => {
    const result = run([{ name: "Ada Vance", phone: "415 555 0142" }, { name: "Paul Ruiz", phone: "415 555 0142" }]);
    assert.deepEqual(result.groups[0]!.evidence.map(({ detail, key }) => [detail, key]), [["…0142", "phone-1"]]);
  });

  it("finds a copied resume with invisible characters in it", () => {
    assert.equal(run([{ name: "Ada Vance", resume: RESUME }, { name: "Paul Ruiz", resume: RESUME.replace(/[aeiou]/g, "$&\u200b") }]).groups.length, 1);
  });

  it("finds the address in what people type", () => {
    for (const text of ["Ada Vance <Ada@Example.com>", "ada@example.com.", "\u200bada@example.com"]) assert.equal(email(text), "ada@example.com", text);
  });

  it("lists a second column that it didn't use, and keeps repeated ones", () => {
    const { people, unused } = readTable("name,phone,mobile,cell\nAda Vance,4155550101,4155550142,4155550101\n");
    assert.deepEqual([people[0]!.phone, unused], ["4155550101", ["mobile"]]);
    assert.equal(readTable("name,email,email\nAda Vance,x@example.com,\n").people[0]!.email, "x@example.com");
  });

  it("joins the columns Name and Surname", () => {
    const names = (csv: string) => readTable(csv).people.map((p) => p.name);
    assert.deepEqual(names("Name,Surname\nMaria,Vance\nMaria Ruiz,Ruiz\n李明,李\n"), ["Maria Vance", "Maria Ruiz", "李明"]);
    assert.throws(() => readTable('{\n "applicants": []\n}'), /list of applicants/);
  });

  it("reads a line of many small pieces quickly", () => {
    const items: TextItem[] = Array.from({ length: 20_000 }, (_, i) => ({ str: "a", transform: [1, 0, 0, 10, i * 8, 0], width: 5, hasEOL: false }));
    const start = performance.now();
    assert.equal(pageLines(items)[0]!.text.length, 39_999);
    assert.ok(performance.now() - start < 2_000);
  });
});
