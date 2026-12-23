/** Every case here was a real bug found by an outside review before the first release. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { findGroups } from "../src/detect.js";
import { renderHtml } from "../src/html.js";
import { parseInput } from "../src/input.js";
import { phone } from "../src/normalize.js";
import { Random, World, disguise, newCv, writeCv } from "../src/synthetic.js";
import type { Applicant } from "../src/types.js";

const cli = fileURLToPath(new URL("../src/cli.js", import.meta.url));
const strong = (r: ReturnType<typeof findGroups>) => r.groups.flatMap((g) => g.members.filter((m) => m.strength === "strong").map((m) => m.name));
const names = ["Ada Vance", "Paul Ruiz", "Rita Moss", "Sven Holt", "Tina Webb"];
const all = (rest: Partial<Applicant>, who = names) => who.map((name, i) => ({ id: String(i), name, ...rest }));

it("placeholder references are not evidence", () => {
  for (const text of ["N/A", "Available upon request", "References available on request", "None provided", "Will be provided", "To be furnished later", "[object Object]"]) {
    assert.deepEqual(strong(findGroups(all({ device: "library-pc", references: [text, text] }))), [], text);
  }
  const people = parseInput(JSON.stringify(names.map((name) => ({ name, device: "library-pc", references: [{ name: `Boss of ${name}`, email: `${name.split(" ")[0]}@example.com` }] }))));
  assert.equal(people[0]?.references?.[0]?.includes("Ada@example.com"), true);
  assert.deepEqual(strong(findGroups(people)), []);
});

it("large copied groups do not vanish", () => {
  const w = new World(new Random(2)), cv = newCv(w.r);
  for (const [size, edits] of [[61, 0.1], [100, 0.1], [200, 0]] as const) {
    const people = Array.from({ length: size }, (_, i) => { const name = w.name(); return { id: String(i), name, resume: writeCv(edits ? disguise(w.r, cv, edits, edits) : cv, { name }) }; });
    assert.ok((findGroups(people).groups[0]?.members.length ?? 0) >= size * 0.9, String(size));
  }
});

it("one applicant cannot hide others by repeating text", () => {
  const cv = newCv(new Random(8)), text = (name: string) => writeCv(cv, { name });
  const flood = { id: "x", name: "Rita Moss", resume: Array(100).fill(text("Rita Moss")).join("\n") };
  const members = findGroups([flood, ...["Ada Vance", "Paul Ruiz"].map((name) => ({ id: name, name, resume: text(name) }))]).groups[0]?.members;
  assert.equal(members?.length, 3);
});

it("identical resumes match when short, flattened or lowercase", () => {
  const long = writeCv(newCv(new Random(8)), { name: "" });
  const short = "Teacher at Bayview School since 2019, grades one to three\nReading specialist with a focus on early literacy\nChoir lead and first aid officer\nSpeaks Spanish";
  for (const resume of [short, long.replace(/\n/g, " "), long.toLowerCase()]) {
    assert.equal(findGroups(all({ resume }, names.slice(0, 2))).groups.length, 1, resume.slice(0, 30));
  }
});

it("relatives are recognized however their names are written", () => {
  const home = { phone: "415 555 0142", device: "family-laptop" };
  for (const pair of [["김 민준", "김 서연"], ["李明", "李华"], ["Vance, Ada", "Vance, Paul"], ["Ada Vance", "Paul Vance Jr."], ["Nguyễn Văn An", "Nguyễn Thị Hoa"], ["Иван Петров", "Анна Петрова"]]) {
    assert.equal(findGroups(all(home, pair)).groups.length, 0, pair.join("/"));
  }
  assert.equal(findGroups(all(home, ["Paul Vance", "Paul Ruiz"])).groups.length, 1);
  const [a, b] = parseInput("first name,last name,phone,device\nAda,de la Cruz,415 555 0142,family-laptop\nPaul,de la Cruz,415 555 0142,family-laptop");
  assert.equal(findGroups([a!, b!]).groups.length, 0);
});

it("a stranger stays limited when their references are copied too", () => {
  const r = new Random(5), cv = newCv(r), references = ["boss@example.com", "lead@example.com"];
  const ring = names.slice(1).map((name, i) => ({ id: String(i), name, device: "farm-1", references, resume: writeCv(disguise(r, cv, 0.15, 0.1), { name }) }));
  const result = findGroups([{ id: "v", name: "Ada Vance", references, resume: writeCv(cv, { name: "Ada Vance" }) }, ...ring]);
  assert.deepEqual(strong(result).sort(), names.slice(1).sort());
});

it("hostile and large input finishes quickly", () => {
  const start = Date.now();
  findGroups([{ id: "1", name: "a".repeat(200_000), resume: "x".repeat(300_000), references: ["y".repeat(200_000)], email: "@".repeat(200_000), phone: "1(".repeat(100_000) }, { id: "2", name: "B C", resume: `1${"(".repeat(200_000)}` }]);
  const w = new World(new Random(6));
  const group = findGroups(Array.from({ length: 2000 }, (_, i) => ({ id: String(i), name: `${w.name()} ${String.fromCharCode(97 + (i % 26))}${String.fromCharCode(97 + ((i / 26) % 26))}x`, device: "one-device" }))).groups[0];
  assert.ok(group!.members.length > 1900);
  assert.ok(Date.now() - start < 8000, `${Date.now() - start} ms`);
});

it("spreadsheet damage does not connect strangers or lose data", () => {
  assert.equal(phone("4.47911E+11"), null);
  const rows = parseInput("sep=,\nid,name,phone,phone 2,reference 1,reference 2\n2,Ada Vance,4155550142,,a@example.com,b@example.com\n,Paul Ruiz,,4155550199,,\n2,Ada Vance,4155550142,,,\n5,,4155550111,,,");
  assert.deepEqual(rows.map((r) => r.phone), ["4155550142", "4155550199", "4155550142", "4155550111"]);
  assert.deepEqual(rows[0]?.references, ["a@example.com", "b@example.com"]);
  assert.equal(new Set(rows.map((r) => r.id)).size, 4);
  assert.equal(findGroups(rows).repeats.length, 1);
});

it("a decoy name does not merge two people", () => {
  const d = { phone: "415 555 0142", device: "abcd1234" };
  assert.equal(findGroups(all(d, ["Ada Vance", "Paul Ruiz", "Ada Vance Paul Ruiz"])).groups.length, 1);
});

it("handles zero device ids, @domains and mixed groups", () => {
  assert.equal(findGroups(all({ device: "00000000-0000-0000-0000-000000000000" })).groups.length, 0);
  assert.equal(findGroups(all({ email: "jobs@agency.example" }), { ignore: ["@agency.example"] }).groups.length, 0);
  for (const g of findGroups(all({ device: "library-pc" })).groups) assert.ok(g.members.every((m) => m.strength === "limited"));
});

it("the web page also says what was not checked", () => {
  assert.match(renderHtml(findGroups(all({ device: "library-pc" }))), /Not checked[^<]*resume/);
});

it("the command line fails clearly and keeps reports private", () => {
  const dir = mkdtempSync(join(tmpdir(), "cantfool-"));
  const run = (...args: string[]) => spawnSync(process.execPath, [cli, ...args], { cwd: dir, encoding: "utf8" });
  writeFileSync(join(dir, "latin1.csv"), Buffer.from("name,phone\nJos\xe9 Mu\xf1oz,4155550142\n", "latin1"));
  assert.match(run("scan", "latin1.csv").stderr, /UTF-8/);
  writeFileSync(join(dir, "empty.csv"), "name,phone\n");
  assert.equal(run("scan", "empty.csv").status, 1);
  writeFileSync(join(dir, "bad.json"), "[\x1b[2J");
  assert.ok(!run("scan", "bad.json").stderr.includes("\x1b"));
  writeFileSync(join(dir, "sci.csv"), "name,phone\nAda Vance,4.47911E+11\n");
  assert.match(run("scan", "sci.csv").stderr, /phone number/);
  const page = join(dir, "r.html");
  writeFileSync(page, ""); chmodSync(page, 0o644);
  run("demo", "--html", "r.html");
  if (process.platform !== "win32") assert.equal(statSync(page).mode & 0o077, 0);
});
