import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { findGroups } from "../src/detect.js";
import { readFolder, readResumeFile } from "../src/files.js";
import { parseInput } from "../src/input.js";
import { mask, ownProfiles, profile } from "../src/normalize.js";
import { readResumes, type Source } from "../src/resume.js";
import { newCv, Random, writeCv } from "../src/synthetic.js";
import type { Applicant } from "../src/types.js";
import { zip } from "./zip.js";

const cv = (seed: number) => writeCv(newCv(new Random(seed)), { name: "" });
const run = (people: Partial<Applicant>[], ignore?: string[]) => findGroups(people.map((p, i) => ({ id: String(i), name: "", ...p })), { ignore });
const strong = (people: Partial<Applicant>[]) => run(people).groups.flatMap((g) => g.members.filter((m) => m.strength === "strong").map((m) => m.name)).sort();
const link = "linkedin.com/in/ada-vance-81b2";

/** A PDF with an address behind a word. */
function linkedPdf(lines: string[]): string {
  const text = `BT /F1 8 Tf 40 780 Td 11 TL ${lines.map((l) => `(${l.replace(/[()\\]/g, "\\$&")}) Tj T*`).join(" ")} ET`;
  const objects = ["<</Type/Catalog/Pages 2 0 R>>", "<</Type/Pages/Kids[3 0 R]/Count 1>>", "<</Type/Page/Parent 2 0 R/MediaBox[0 0 900 800]/Contents 4 0 R/Annots[6 0 R]/Resources<</Font<</F1 5 0 R>>>>>>",
    `<</Length ${text.length}>>stream\n${text}\nendstream`, "<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>", `<</Type/Annot/Subtype/Link/Rect[40 740 90 755]/A<</S/URI/URI(https://www.${link}/)>>>>`];
  let out = "%PDF-1.4\n";
  const at = objects.map((o, i) => { const start = out.length; out += `${i + 1} 0 obj${o}endobj\n`; return start; });
  return `${out}xref\n0 7\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, "0")} 00000 n \n`).join("")}trailer<</Size 7/Root 1 0 R>>\nstartxref\n${out.length}\n%%EOF`;
}

describe("links to a profile", () => {
  it("reads the same page from every way to write it", () => {
    for (const url of ["https://www.linkedin.com/in/Ada-Vance-81b2/", "http://de.linkedin.com/in/ada-vance-81b2?trk=x", "LinkedIn.com/in/ada-vance-81b2/details/skills", "see linkedin.com/in/ada-vance-81b2."]) assert.equal(profile(url), link, url);
    assert.equal(profile("https://www.linkedin.com/in/%D0%B0%D0%BD%D0%BD%D0%B0"), "linkedin.com/in/анна");
    assert.equal(profile("https://github.com/adavance?tab=repositories"), "github.com/adavance");
  });
  it("ignores projects, companies, pages of the site, placeholders and broken links", () => {
    for (const url of ["github.com/adavance/shop", "linkedin.com/company/example", "github.com/features", "gist.github.com/adavance", "notgithub.com/adavance", "me@github.com/adavance", "linkedin.com/in/your-name", "linkedin.com/in/yourprofile", "linkedin.com/in/john-doe", "github.com/username", "linkedin.com/in/xxxxx", "linkedin.com/in/ada-", "github.com/jake", "linkedin.com/in/posquit0", "linkedin.com/in/john.doe", "gitlab.com/your_id", "linkedin.com/in/...", "linkedin.com/in/"]) assert.equal(profile(url), null, url);
  });
  it("takes the page with the applicant's own name before another one", () => {
    assert.deepEqual(ownProfiles(`Resume by linkedin.com/in/gita-nash\nlinkedin.com/in/ada-vance`, "Ada Vance"), ["linkedin.com/in/ada-vance"]);
  });
  it("is quick with hostile links, and doesn't print whole ones", () => {
    const start = performance.now();
    for (const part of ["username", "x", "your-", "linkedin.com/in/", "github.com/x?"]) ownProfiles(`linkedin.com/in/${part.repeat(20_000)}!`, "Ada Vance");
    assert.ok(performance.now() - start < 1000);
    assert.equal(mask("profile", link), "linkedin.com/in/ad…");
  });
});

describe("one profile under several names", () => {
  it("connects them, as limited evidence", () => {
    const { groups } = run(["Paul Ruiz", "Rita Moss", "Sven Holt"].map((name, i) => ({ name, resume: `${link}\n${cv(i)}` })));
    assert.deepEqual([groups[0]?.members.length, groups[0]?.strength, groups[0]?.evidence[0]?.kind], [3, "limited", "profile"]);
  });
  it("is strong together with a device", () => {
    assert.equal(strong(["Paul Ruiz", "Rita Moss"].map((name) => ({ name, device: "d18a77", profiles: [link] }))).length, 2);
  });
  it("keeps the person whose resume and link were copied limited", () => {
    const resume = `${link}\n${cv(1)}`;
    assert.deepEqual(strong([{ name: "Ada Vance", resume }, ...["Paul Ruiz", "Rita Moss", "Sven Holt"].map((name) => ({ name, device: "d18a77", resume }))]), ["Paul Ruiz", "Rita Moss", "Sven Holt"]);
  });
  it("recognizes one person who applied twice, also in two scripts", () => {
    assert.equal(run([{ name: "Ada Vance", profiles: [link] }, { name: "Ada Vance", profiles: [link] }]).repeats.length, 1);
    assert.equal(run([{ name: "李明", profiles: ["linkedin.com/in/li-ming-7"] }, { name: "Li Ming", profiles: ["linkedin.com/in/li-ming-7"] }]).groups.length, 0);
  });
  it("leaves out a resume writer's own page, a value the user vouches for, and links of references", async () => {
    const people = ["Paul Ruiz", "Rita Moss"].map((name) => ({ name, profiles: [link] }));
    assert.equal(run(people.map((p) => ({ ...p, resumeAuthor: "Ada Vance" }))).groups.length, 0);
    assert.equal(run(people, [`https://www.${link}`]).groups.length, 0);
    const text = (i: number) => `${["Paul Ruiz", "Rita Moss"][i]}\n${cv(i)}\nReferences\nAda Vance, ${link}`;
    const files: Source[] = [0, 1].map((i) => ({ file: `${i}.txt`, size: 100, bytes: async () => new TextEncoder().encode(text(i)) }));
    const read = await readResumes(files, () => Promise.reject(new Error()));
    assert.deepEqual(read.people.map((p) => p.profiles), [[], []]);
  });
  it("does not take a reference's page for the applicant's, wherever the resume comes from", async () => {
    const dir = mkdtempSync(join(tmpdir(), "cantfool-profile-")), read = () => Promise.reject(new Error());
    const lines = (i: number) => [["Paul Ruiz", "Rita Moss"][i]!, ...cv(i).split("\n").filter(Boolean), "References", "Ada Vance, former manager"];
    const word = (i: number, url: string) => zip({ "word/document.xml": `<w:document><w:body>${lines(i).map((l) => `<w:p><w:r><w:t>${l}</w:t></w:r></w:p>`).join("")}</w:body></w:document>`, "word/_rels/document.xml.rels": `<Relationships><Relationship Id="rId4" Type="http://x/relationships/hyperlink" Target="${url}"/></Relationships>` });
    const files = (urls: string[]): Source[] => urls.map((url, i) => ({ file: `${i}.docx`, size: 100, bytes: async () => word(i, url) }));
    assert.deepEqual((await readResumes(files([`https://${link}`, `https://${link}`]), read)).people.map((p) => p.profiles), [[], []]);
    assert.deepEqual((await readResumes(files(["https://linkedin.com/in/paul-ruiz-3"]), read)).people[0]!.profiles, ["linkedin.com/in/paul-ruiz-3"]);
    // The same from a PDF, where the page of the reference can be clicked
    for (const i of [0, 1]) writeFileSync(join(dir, `${i}.pdf`), linkedPdf(lines(i)));
    assert.deepEqual((await readFolder(dir)).people.map((p) => p.profiles), [[], []]);
    // And from the text in a spreadsheet
    assert.equal(run([0, 1].map((i) => ({ name: lines(i)[0]!, resume: `${lines(i).join("\n")}, ${link}` }))).groups.length, 0);
  });
  it("keeps the clients of an agency limited when its phone and its recruiter's page are on every resume", () => {
    const agency = { phone: "415 555 0142", ip: "8.8.4.4", resumeAuthor: "Harbor Staffing", profiles: [link] };
    const [group] = run(["Paul Ruiz", "Rita Moss", "Sven Holt", "Tina Webb"].map((name) => ({ name, ...agency }))).groups;
    assert.deepEqual([group?.members.length, group?.strength], [4, "limited"]);
  });
  it("does not take two people with one profile for relatives", () => {
    assert.equal(run([{ name: "Paul Ruiz", profiles: [link] }, { name: "Rita Ruiz", profiles: [link] }]).groups.length, 1);
  });
  it("reads them from a spreadsheet", () => {
    assert.deepEqual(parseInput("name,LinkedIn URL,GitHub\nAda Vance,https://linkedin.com/in/ada-vance-81b2,\n")[0]?.profiles, ["https://linkedin.com/in/ada-vance-81b2"]);
  });
  it("finds the address behind the word in a Word file, stored in either way", async () => {
    const page = (inside: string) => `<w:document><w:body><w:p>${inside}</w:p>${cv(3).split("\n").map((l) => `<w:p><w:r><w:t>${l}</w:t></w:r></w:p>`).join("")}</w:body></w:document>`;
    const word = "<w:r><w:t>LinkedIn</w:t></w:r>", dir = mkdtempSync(join(tmpdir(), "cantfool-profile-"));
    writeFileSync(join(dir, "a.docx"), zip({ "word/document.xml": page(`<w:hyperlink r:id="rId4">${word}</w:hyperlink>`), "word/_rels/document.xml.rels": `<Relationships><Relationship Id="rId4" Type="http://x/relationships/hyperlink" Target="https://www.${link}/" TargetMode="External"/></Relationships>` }));
    writeFileSync(join(dir, "b.docx"), zip({ "word/document.xml": page(`<w:r><w:instrText xml:space="preserve"> HYPERLINK "https://www.${link}/" </w:instrText></w:r>${word}`) }));
    for (const file of ["a.docx", "b.docx"]) assert.deepEqual((await readResumeFile(join(dir, file))).links, [`https://www.${link}/`], file);
  });
  it("finds the address behind the word in a PDF", async () => {
    const file = join(mkdtempSync(join(tmpdir(), "cantfool-profile-")), "a.pdf");
    writeFileSync(file, linkedPdf(["Paul Ruiz", "LinkedIn", ...cv(2).split("\n").filter(Boolean).slice(0, 8)]));
    assert.deepEqual((await readResumeFile(file)).links, [`https://www.${link}/`]);
  });
});
