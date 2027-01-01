import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { findGroups } from "../src/detect.js";
import { difference, totalOf } from "../src/explain.js";
import { renderHtml } from "../src/html.js";
import { readTableFile } from "../src/input.js";
import { matchResumes, type Source } from "../src/resume.js";
import { redact, renderCsv } from "../src/share.js";
import { zip } from "./zip.js";
import { benchmarkPopulation, disguise, newCv, Random, World, writeCv } from "../src/synthetic.js";

const cli = fileURLToPath(new URL("../src/cli.js", import.meta.url));
const temp = () => mkdtempSync(join(tmpdir(), "cantfool-share-"));

/** A workbook with one part per sheet. `strings` is the content of the shared texts. */
const xlsx = (sheets: { name: string; rows: string; state?: string }[], strings = "") => zip({
  "xl/workbook.xml": `<workbook><sheets>${sheets.map((s, i) => `<sheet name="${s.name}" sheetId="${i + 1}"${s.state ? ` state="${s.state}"` : ""} r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`,
  "xl/_rels/workbook.xml.rels": `<Relationships>${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://x/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="s" Type="http://x/sharedStrings" Target="sharedStrings.xml"/></Relationships>`,
  "xl/sharedStrings.xml": `<sst>${strings}</sst>`,
  ...Object.fromEntries(sheets.map((s, i) => [`xl/worksheets/sheet${i + 1}.xml`, `<worksheet><sheetData>${s.rows}</sheetData></worksheet>`])),
});
const text = (ref: string, value: string) => `<c r="${ref}" t="inlineStr"><is><t>${value}</t></is></c>`;
const row = (...cells: string[]) => `<row>${cells.join("")}</row>`;

describe("Excel files", () => {
  it("puts values in their own column when cells are left out", async () => {
    const header = row(text("A1", "ID"), text("B1", "Name"), text("C1", "Email"), text("D1", "Phone"));
    const { people } = await readTableFile(xlsx([{ name: "S", rows: header + row(text("B2", "Ada Vance"), '<c r="D2"><v>1.4155550142E10</v></c>') }]));
    assert.deepEqual([people[0]?.name, people[0]?.email, people[0]?.phone], ["Ada Vance", undefined, "14155550142"]);
  });
  it("reads shared and formatted text without its pronunciation, and prefixed tags", async () => {
    const strings = "<si><t>Name</t></si><si><r><t>佐藤 </t></r><r><t>健</t></r><rPh sb=\"0\" eb=\"1\"><t>サトウ</t></rPh></si><si/><si><t>R&amp;D_x000D_</t></si>";
    const { people, unused } = await readTableFile(xlsx([{ name: "S", rows: '<x:row><x:c r="A1" t="s"><x:v>0</x:v></x:c><x:c r="B1" t="s"><x:v>3</x:v></x:c></x:row><x:row><x:c r="A2" t="s"><x:v>1</x:v></x:c></x:row>' }], strings));
    assert.equal(people[0]?.name, "佐藤 健");
    assert.match(unused[0]!, /^R&D/);
  });
  it("skips hidden and empty sheets, and names the ones it leaves out", async () => {
    const people = row(text("A1", "Name")) + row(text("A2", "Ada Vance"));
    const found = await readTableFile(xlsx([{ name: "Secret", rows: people, state: "hidden" }, { name: "Empty", rows: "" }, { name: "People", rows: people }, { name: "Notes", rows: people }]));
    assert.deepEqual([found.people.length, found.others], [1, ["Notes"]]);
  });
  it("does not connect strangers whose long device number Excel shortened", async () => {
    const rows = row(text("A1", "Name"), text("B1", "Device")) + row(text("A2", "Ada Vance"), '<c r="B2"><v>1234567890123450000</v></c>') + row(text("A3", "Paul Ruiz"), '<c r="B3"><v>1.23456789012345E+18</v></c>');
    assert.equal(findGroups((await readTableFile(xlsx([{ name: "S", rows }]))).people).groups.length, 0);
  });
  it("says what is wrong with a file it can't read", async () => {
    await assert.rejects(readTableFile(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0])), /password.*old \.xls/);
    await assert.rejects(readTableFile(zip({ "a.txt": "x" })), /can't be read as an Excel/);
    // A small file whose cells all point at one long text
    const bomb = xlsx([{ name: "S", rows: `<row>${'<c t="s"><v>0</v></c>'.repeat(900)}</row>` }], `<si><t>${"x".repeat(1_000_000)}</t></si>`);
    await assert.rejects(readTableFile(bomb), /can't be read/);
  });
});

describe("resumes next to a spreadsheet", () => {
  const cv = (seed: number, name: string, contact: string) => `${name}\n${contact}\n${writeCv(newCv(new Random(seed)), { name: "" })}`;
  const files = (all: Record<string, string>): Source[] => Object.entries(all).map(([file, body]) => ({ file, size: body.length, bytes: async () => new TextEncoder().encode(body) }));
  const noPdf = () => Promise.reject(new Error());
  it("finds each person's resume by email or phone, and never by name alone", async () => {
    const people = [{ id: "1", name: "Ada Vance", email: "ada@example.com" }, { id: "2", name: "Paul Ruiz", phone: "+44 7911 123456" }, { id: "3", name: "Rita Moss", email: "rita@example.com" }] as Parameters<typeof matchResumes>[0];
    const { matched, unread } = await matchResumes(people, files({ "x.txt": cv(1, "Ada Vance", "ADA@example.com"), "y.txt": cv(2, "Paul Ruiz", "07911 123456"), "z.txt": cv(3, "Rita Moss", "other@example.com") }), noPdf);
    assert.deepEqual([matched, people.map((p) => !!p.resume)], [2, [true, true, false]]);
    assert.deepEqual(unread.map((u) => u.file), ["z.txt"]);
  });
  it("uses the name to choose between people who share a phone, and doesn't guess", async () => {
    const people = [{ id: "1", name: "Ada Vance", phone: "415 555 0142" }, { id: "2", name: "Paul Ruiz", phone: "415 555 0142" }] as Parameters<typeof matchResumes>[0];
    const { unread } = await matchResumes(people, files({ "Paul Ruiz.txt": cv(1, "Paul Ruiz", "415 555 0142"), "q.txt": cv(2, "Rita Moss", "415 555 0142") }), noPdf);
    assert.deepEqual(people.map((p) => !!p.resume), [false, true]);
    assert.match(unread[0]!.reason, /several applicants share/);
  });
});

const world = () => {
  const g = new World(new Random(5)), cv = newCv(g.r), device = g.device();
  cv.jobs[0]!.bullets[0] = "Built <img src=x onerror=alert(1)> widgets for the hospital booking team in four countries";
  for (let i = 0; i < 30; i++) g.add("ring", "r", { device, cv: disguise(g.r, cv, 0.15, 0.3) });
  return g.people.map(({ ring: _ring, scenario: _scenario, ...a }) => a);
};

describe("the comparison of resumes", () => {
  it("shows matching lines side by side, for a limited number of pairs", () => {
    const [group] = findGroups(world()).groups, resume = group!.evidence.find((e) => e.kind === "resume")!;
    assert.ok(resume.pairs!.length <= 10);
    for (const p of resume.pairs!) {
      assert.ok(p.lines.length && p.lines.length <= 12 && p.matched >= p.lines.length);
      assert.ok(p.applicants.every((id) => resume.applicants.includes(id)));
    }
    const html = renderHtml(findGroups(world()));
    assert.match(html, /Compare the resumes/);
    assert.ok(!html.includes("<img"));
    assert.ok(html.length < 200_000);
  });
  it("says which rows of the graph each comparison is about, so that a line can open it", () => {
    const r = findGroups(world().slice(0, 4)), html = renderHtml(r), rows = new Map([...html.matchAll(/data-p="(p\d+)" data-who="\d+" data-name="([^"]+)"/g)].map((m) => [m[1]!, m[2]!]));
    const pairs = [...html.matchAll(/<details class="pair" data-of="(p\d+) (p\d+)"[^>]*><summary>(.+?) and (.+?): /g)];
    assert.ok(rows.size === 4 && pairs.length);
    for (const [, a, b, first, second] of pairs) assert.deepEqual([rows.get(a!), rows.get(b!)], [first, second]);
  });
  it("puts each line under the person who wrote it", () => {
    const people = world().slice(0, 4), resume = new Map(people.map((p) => [p.id, p.resume!]));
    for (const p of findGroups(people).groups[0]!.evidence.find((e) => e.kind === "resume")!.pairs!) {
      for (const pair of p.lines) pair.forEach((line, i) => assert.ok(resume.get(p.applicants[i]!)!.includes(line), line));
    }
  });
  it("marks the words that differ", () => {
    const [a, b] = difference("Saving the team 30 hours.", "saving our team 30 hours a week");
    assert.deepEqual(a.filter((p) => p.differs).map((p) => p.text), ["the"]);
    assert.deepEqual(b.filter((p) => p.differs).map((p) => p.text), ["our", "a week"]);
    assert.equal(a.map((p) => p.text).join(" "), "Saving the team 30 hours.");
  });
});

it("gives a reason for everyone who is limited, and enough points for everyone who is strong", () => {
  for (const g of findGroups(benchmarkPopulation(3)).groups) for (const m of g.members) {
    if (m.strength === "limited") assert.ok(m.reason, m.id);
    else assert.ok(!m.reason && totalOf(m) >= 4, m.id);
  }
});

describe("sharing a result", () => {
  it("leaves out everything that says who it is about", () => {
    const people = world().slice(0, 5).map((p) => ({ ...p, phone: "+1 415 555 0142", references: ["boss@example.com"] }));
    people.push({ ...people[0]!, id: "again" });
    const r = redact(findGroups(people)), all = JSON.stringify(r) + renderHtml(r) + renderCsv(r);
    assert.equal(r.repeats.length, 1);
    for (const p of people) for (const secret of [p.name, p.name.split(" ")[1]!, p.id, p.email!, p.device!.slice(0, 4), "0142", "bo…"]) assert.ok(!all.includes(secret), secret);
    assert.ok(!all.includes("hospital"));
  });
  it("writes a spreadsheet that can't run a formula", () => {
    const shared = { device: "abcd1234", phone: "4155550142" };
    const csv = renderCsv(findGroups([{ id: "+1", name: '=HYPERLINK("http://x.example")', ...shared }, { id: "@a", name: "Paul Ruiz", ...shared }]));
    assert.match(csv, /"'=HYPERLINK\(""http/);
    assert.match(csv, /,'\+1,/);
    assert.match(csv, /,'@a,/);
  });
});

it("compares several folders, and finds resumes for a list, from the command line", () => {
  const dir = temp(), run = (...args: string[]) => spawnSync(process.execPath, [cli, ...args], { cwd: dir, encoding: "utf8" });
  const cv = writeCv(newCv(new Random(8)), { name: "" });
  for (const [folder, name, mail] of [["march", "Ada Vance", "ada@example.com"], ["april", "Paul Ruiz", "paul@example.com"]] as const) {
    mkdirSync(join(dir, folder));
    writeFileSync(join(dir, folder, "cv.txt"), `${name}\n${mail}\n${cv}`);
  }
  const both = JSON.parse(run("scan", "march", "april", "--json").stdout);
  assert.deepEqual(both.groups[0].members.map((m: { id: string }) => m.id).sort(), ["april/cv.txt", "march/cv.txt"]);
  assert.match(run("scan", "march", "./march").stderr, /named twice/);
  assert.match(run("scan", "march", "--resumes", "april").stderr, /goes with a spreadsheet/);
  writeFileSync(join(dir, "list.csv"), "name,email,device\nAda Vance,ada@example.com,abcd1234\nPaul Ruiz,paul@example.com,abcd1234\n");
  const listed = run("scan", "list.csv", "--resumes", ".", "--csv", "out.csv", "--redact");
  assert.match(listed.stderr, /resumes of 2 of 2/);
  assert.match(listed.stdout, /2 applicants tied together/);
  assert.ok(!/Vance|Ruiz/.test(listed.stdout + readFileSync(join(dir, "out.csv"), "utf8")));
  if (process.platform !== "win32") assert.equal(statSync(join(dir, "out.csv")).mode & 0o077, 0);
});

it("publishes the same numbers in the README as in the benchmark", () => {
  const root = new URL("../../", import.meta.url), read = (file: string) => readFileSync(new URL(file, root), "utf8");
  const readme = read("README.md"), results = read("docs/results.md");
  const [, applicants, inRings] = results.match(/populations, ([\d,]+) applicants, ([\d,]+) of/)!;
  assert.ok(readme.includes(`${applicants} invented applicants, ${inRings} of them in rings`));
  const rates = (text: string) => [...text.matchAll(/^\| (\*\*Strong evidence\*\*|Strong or limited evidence|Baseline[^|]*?) \| (\d+%) \| (\d+%) \|/gm)].map((m) => m.slice(1, 4));
  assert.equal(rates(results).length, 3);
  assert.deepEqual(rates(readme), rates(results));
  const [precision, recall] = rates(results)[0]!.slice(1).map((v) => parseInt(v, 10)) as [number, number];
  assert.ok(readme.includes(`${100 - precision}% were innocent, and ${100 - recall}% of ring members`));
});

it("links only to files that are there", () => {
  const root = new URL("../../", import.meta.url);
  for (const file of ["README.md", "CONTRIBUTING.md", "docs/LIMITS.md"]) {
    const page = new URL(file, root);
    for (const [, link] of readFileSync(page, "utf8").matchAll(/\]\((?!https?:|#)([^)#]+)[^)]*\)/g)) assert.ok(existsSync(new URL(link!, page)), `${file}: ${link}`);
  }
});

describe("lines in the report", () => {
  const lines = ["Cloud platforms and services such as ECS EKS EC2", "Infrastructure as code with Terraform Ansible CloudFormation Packer", "Containers and orchestration with Kubernetes Docker Helm Karpenter", "Led the move of forty services to containers", "Cut the monthly hosting bill by moving batch work"];
  const shown = (a: string, b: string) => {
    const people = [["Ada Vance", a], ["Paul Ruiz", b]].map(([name, last], i) => ({ id: `s${i}`, name: name!, resume: [...lines, last].join("\n") }));
    return findGroups(people).groups[0]!.evidence.flatMap((e) => e.pairs ?? []).flatMap((p) => p.lines).find(([x]) => x.startsWith("Senior"));
  };
  it("keep their dates, so that different ones show", () => {
    for (const [a, b] of [["(2015-2019)", "(2018-2023)"], ["2015 - 2019", "03.2018 - 04.2023"]] as const) {
      const job = "Senior software engineer at Acme Corporation in Boston ";
      assert.deepEqual(shown(job + a, job + b), [job + a, job + b]);
    }
  });
  it("leave phone numbers out", () => {
    const text = JSON.stringify(shown("Senior software engineer at Acme Corporation in Boston +1 415 555 0142", "Senior software engineer at Acme Corporation in Boston 415-555-2019"));
    assert.ok(text.includes("Boston") && !/555/.test(text), text);
  });
});
