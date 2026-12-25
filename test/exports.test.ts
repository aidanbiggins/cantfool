import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { findGroups } from "../src/detect.js";
import { headline, rowsOf } from "../src/explain.js";
import { renderHtml } from "../src/html.js";
import { decodeTable, readTable } from "../src/input.js";
import { emails, phoneParts } from "../src/normalize.js";
import { renderText } from "../src/report.js";
import { matchResumes, stillUnread, type Source } from "../src/resume.js";
import { redact } from "../src/share.js";
import { disguise, newCv, Random, World } from "../src/synthetic.js";

/** Headings as these systems document them. The people are invented. */
const EXPORTS: Record<string, string> = {
  Greenhouse: "First name,Last name,Applied for,Email (home),Email (work),Phone (mobile),Phone (work),Social Media\n" +
    "Ada,Vance,Engineer,ada@example.com,,415 555 0142,,linkedin.com/in/adavance81\nPaul,Ruiz,Engineer,,paul@example.com,415 555 0142,,https://www.linkedin.com/in/adavance81/\n",
  Lever: 'Opportunity ID,Contact Id,Contact Name,Emails,Phones,Links\no1,c1,Ada Vance,"ada@example.com,a@example.com","415-555-0100,415-555-0142","https://ada.example.com,https://linkedin.com/in/adavance81"\n' +
    "o2,c2,Paul Ruiz,paul@example.com,415-555-0142,linkedin.com/in/adavance81\n",
  Ashby: "Name,Email Address(es),\"Phone Number (Primary, Personal)\",LinkedIn Profile URL\nAda Vance,ada@example.com,4155550142,linkedin.com/in/adavance81\nPaul Ruiz,paul@example.com,4155550142,linkedin.com/in/adavance81\n",
  Workable: "id,download,name,email,phone,social profiles,job\n1,ada.pdf,Ada Vance,ada@example.com,4155550142,https://ada.example.com https://linkedin.com/in/adavance81,QA\n2,paul.pdf,Paul Ruiz,paul@example.com,4155550142,https://linkedin.com/in/adavance81,QA\n",
  LinkedIn: "candidate_id,project_id,first_name,last_name,emails,phone_numbers,profile_url\n1,9,Ada,Vance,ada@example.com;a@example.com,4155550100;4155550142,https://www.linkedin.com/in/adavance81\n2,9,Paul,Ruiz,paul@example.com,4155550142,https://www.linkedin.com/in/adavance81\n",
  "a form": "Timestamp,Email Address,What is your full name?,Your phone number,Link to your LinkedIn profile (required)\n1/2/2026,ada@example.com,Ada Vance,4155550142,linkedin.com/in/adavance81\n1/2/2026,paul@example.com,Paul Ruiz,4155550142,linkedin.com/in/adavance81\n",
};

describe("lists from hiring systems", () => {
  for (const [system, csv] of Object.entries(EXPORTS)) it(`reads the headings of ${system}`, () => {
    const { people } = readTable(csv), { groups, coverage } = findGroups(people);
    assert.deepEqual(people.map((p) => p.name), ["Ada Vance", "Paul Ruiz"]);
    assert.equal(coverage.email, 2);
    assert.deepEqual(groups[0]?.evidence.map((e) => e.kind).sort(), ["phone", "profile"]);
  });

  it("finds the headings below a title, whatever separates the columns", () => {
    for (const sep of [",", ";", "\t"]) {
      const lines = [["Candidate report"], ["Created, on 2 May, 2026"], [], ["Name", "Email"], ["Ada Vance", "ada@example.com"]];
      assert.deepEqual(readTable(lines.map((l) => l.join(sep)).join("\n")).people.map((p) => [p.name, p.email]), [["Ada Vance", "ada@example.com"]]);
    }
  });

  it("doesn't take another column for the applicant's", () => {
    const { people, unused } = readTable("Name,Recruiter Email,Phone (work),Reference code,Referrer Name,Company phone\nAda Vance,r@example.com,4155550142,J-17,Paul Ruiz,4155550143\n");
    assert.deepEqual([people[0]!.name, people[0]!.email, people[0]!.phone, people[0]!.references], ["Ada Vance", undefined, undefined, undefined]);
    assert.equal(unused.length, 5);
  });

  it("takes a contact's name only when there is no other", () => {
    assert.deepEqual(readTable("First name,Last name,Contact name\nAda,Vance,Gita Nash\nPaul,Ruiz,Gita Nash\n").people.map((p) => p.name), ["Ada Vance", "Paul Ruiz"]);
  });

  it("knows a link or a file name from the text of a resume", () => {
    const { people, unused } = readTable("name,resume\nAda Vance,https://files.example.com/a.pdf\nPaul Ruiz,cv.pdf (https://files.example.com/b)\n");
    assert.deepEqual([people.map((p) => p.resume), unused], [[undefined, undefined], ["resume (it has links, not resumes)"]]);
    assert.equal(readTable("name,resume\nAda Vance,ada.pdf\n").people[0]!.resumeFile, "ada.pdf");
    assert.equal(readTable('name,resume\nAda Vance,"Built things and more.\nSee https://example.com for the whole story of what I did there"\n').people[0]!.resume, "Built things and more.\nSee https://example.com for the whole story of what I did there");
  });

  it("reads lists in JSON, and Excel's Unicode text", () => {
    const { people } = readTable('[{"first_name":"Ada","last_name":"Vance","email_addresses":[{"value":"ada@example.com","type":"home"},{"value":"a@example.com"}],"phone_numbers":[]}]');
    assert.deepEqual([people[0]!.email, people[0]!.phone], ["ada@example.com; a@example.com", undefined]);
    const bytes = new Uint8Array(Buffer.from("\uFEFFName\tEmail\nJosé Vance\tj@example.com\n", "utf16le"));
    assert.equal(readTable(decodeTable(bytes)).people[0]!.name, "José Vance");
  });
});

it("reads several addresses and numbers from one cell", () => {
  assert.deepEqual(emails('Work: ada@example.com, "Vance, Ada" <a@example.com>; n/a'), ["ada@example.com", "a@example.com"]);
  assert.deepEqual(emails("ada@example.com a@example.com"), ["ada@example.com", "a@example.com"]);
  const numbers = (text: string) => phoneParts(text).length;
  assert.deepEqual(["(415) 555-0142 (mobile), 415-555-0199", "Mobile: 415 555 0142 Home: 415 555 0199", "415 555 0142 / 415 555 0199"].map(numbers), [2, 2, 2]);
  // One number, however it is written
  assert.deepEqual(["4,155,550,142", "415 555 0142, ext. 5", "+44 (0)7911 123456"].map(numbers), [1, 1, 1]);
  const start = performance.now();
  emails("@ ".repeat(50_000)); phoneParts("1 a".repeat(50_000));
  assert.ok(performance.now() - start < 200);
});

describe("people who applied for several jobs", () => {
  const ring = (times: number) => {
    const g = new World(new Random(7)), cv = newCv(g.r);
    for (let i = 0; i < 4; i++) g.add("ring", "r", { cv: i ? disguise(g.r, cv, 0.2, 0.3) : cv, device: "d18a77c2" });
    for (let i = 0; i < 60; i++) g.add("x", null);
    return findGroups(g.people.flatMap(({ ring: _ring, scenario: _scenario, ...a }) => Array.from({ length: times }, (_, k) => ({ ...a, id: `${a.id}/${k}` }))));
  };
  it("are one person each, and their own copies don't hide a copied resume", () => {
    const once = ring(1), often = ring(8);
    assert.deepEqual([once.groups.length, often.groups.length, often.groups[0]!.members.length], [1, 1, 32]);
    assert.deepEqual(often.groups[0]!.members.map((m) => totalOf(m.points)), Array(32).fill(totalOf(once.groups[0]!.members[0]!.points)));
    assert.equal(rowsOf(often.groups[0]!).length, 4);
    assert.equal(headline(often.groups[0]!), "4 applicants tied together by independent evidence (32 applications)");
    assert.equal(headline(once.groups[0]!), "4 applicants tied together by independent evidence");
    assert.match(renderText(often, false), /^\s*64 applicants \(512 applications\) checked/);
    for (const page of [renderText(often, false), renderHtml(often)]) assert.ok(!/32 (applicants|people)/.test(page));
    const pairs = often.groups[0]!.evidence.flatMap((e) => e.pairs ?? []).map((p) => p.applicants.map((id) => id.split("/")[0]).sort().join());
    assert.equal(new Set(pairs).size, pairs.length);
  });
  it("stay one person in a result without names", () => {
    const g = redact(ring(3)).groups[0]!;
    assert.equal(rowsOf(g).length, 4);
    assert.equal(new Set(g.members.map((m) => m.name)).size, 4);
    assert.ok(g.members.every((m) => m.name === `Applicant ${m.person}`));
  });
  const totalOf = (points: object) => Object.values(points).reduce((a: number, b: number) => a + b, 0);
});

it("gives a resume to the person whose row names the file", async () => {
  const bytes = (text: string) => async () => new TextEncoder().encode(text), words = "Rebuilt the billing service so invoices finish before midnight and nobody waits. ".repeat(4);
  const sources: Source[] = [{ file: "files/ada.txt", size: 400, bytes: bytes(words) }, { file: "a/resume.txt", size: 400, bytes: bytes(words) }, { file: "b/resume.txt", size: 400, bytes: bytes(words) }];
  const people = readTable("name,resume\nAda Vance,ada.txt\nPaul Ruiz,resume.txt\n").people;
  const found = await matchResumes(people, sources, async () => { throw new Error("no PDFs here"); });
  // Two files are called resume.txt, and nothing says which is Paul's
  assert.deepEqual([!!people[0]!.resume, !!people[1]!.resume, found.unread.length], [true, false, 2]);
  assert.deepEqual(stillUnread([{ file: "ada.txt", reason: "not found" }, { file: "resume.txt", reason: "not found" }], people).map((u) => u.file), ["resume.txt"]);
});
