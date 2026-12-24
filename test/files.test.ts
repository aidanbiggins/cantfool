import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { deflateRawSync } from "node:zlib";
import { attachResumes, readFolder, readResumeFile } from "../src/files.js";
import { pageLines } from "../src/pdf.js";
import { contactDetails, guessName } from "../src/resume.js";
import { findGroups } from "../src/detect.js";
import { parseInput } from "../src/input.js";
import { zipEntries } from "../src/zip.js";
import { Random, newCv, writeCv } from "../src/synthetic.js";

const cli = fileURLToPath(new URL("../src/cli.js", import.meta.url));
const temp = () => mkdtempSync(join(tmpdir(), "cantfool-files-"));
const resume = (seed: number, name: string, contact: string) => `${name}\n${contact}\n${writeCv(newCv(new Random(seed)), { name: "" })}`;

/** The smallest zip that Word's format needs. */
function zip(files: Record<string, string | Buffer>): Buffer {
  const locals: Buffer[] = [], central: Buffer[] = [];
  let offset = 0;
  for (const [name, body] of Object.entries(files)) {
    const data = deflateRawSync(body), local = Buffer.alloc(30), entry = Buffer.alloc(46);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 8); local.writeUInt32LE(data.length, 18); local.writeUInt16LE(Buffer.byteLength(name), 26);
    entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt16LE(8, 10); entry.writeUInt32LE(data.length, 20); entry.writeUInt32LE(body.length, 24); entry.writeUInt16LE(Buffer.byteLength(name), 28); entry.writeUInt32LE(offset, 42);
    locals.push(local, Buffer.from(name), data);
    central.push(entry, Buffer.from(name));
    offset += 30 + Buffer.byteLength(name) + data.length;
  }
  const end = Buffer.alloc(22), directory = Buffer.concat(central);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(files).length, 10); end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}
const paragraph = (text: string) => `<w:p><w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;
const docx = (text: string, extra: Record<string, string> = {}) => zip({ "word/document.xml": `<w:document><w:body>${text.split("\n").map(paragraph).join("")}</w:body></w:document>`, ...extra });

function pdf(lines: string[], author: string): string {
  const text = `BT /F1 10 Tf 40 760 Td 14 TL ${lines.map((l) => `(${l.replace(/[()\\]/g, "\\$&")}) Tj T*`).join(" ")} ET`;
  const objects = ["<</Type/Catalog/Pages 2 0 R>>", "<</Type/Pages/Kids[3 0 R]/Count 1>>", "<</Type/Page/Parent 2 0 R/MediaBox[0 0 900 800]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>",
    `<</Length ${text.length}>>stream\n${text}\nendstream`, "<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>", `<</Author(${author})>>`];
  let out = "%PDF-1.4\n";
  const at = objects.map((o, i) => { const start = out.length; out += `${i + 1} 0 obj${o}endobj\n`; return start; });
  return `${out}xref\n0 7\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, "0")} 00000 n \n`).join("")}trailer<</Size 7/Root 1 0 R/Info 6 0 R>>\nstartxref\n${out.length}\n%%EOF`;
}

describe("resume files", () => {
  it("reads Word files, with the page header, the author and text boxes once", async () => {
    const file = join(temp(), "a.docx");
    writeFileSync(file, docx(`Ada Vance\nLed R&amp;D at Example Company for six years and hired the team that runs it today\nCaf&#233; volunteer`, {
      "word/header1.xml": `<w:hdr>${paragraph("ada@example.com")}<mc:AlternateContent><mc:Choice>${paragraph("Box")}</mc:Choice><mc:Fallback>${paragraph("Box")}</mc:Fallback></mc:AlternateContent></w:hdr>`,
      "docProps/core.xml": "<cp:coreProperties><dc:creator>Gita Nash</dc:creator></cp:coreProperties>",
    }));
    const { text, author } = await readResumeFile(file);
    assert.equal(author, "Gita Nash");
    assert.match(text, /^ada@example\.com\nBox\n\nAda Vance\nLed R&D at .*\nCafé volunteer\n$/);
  });

  it("reads Word files whose main part has another name", async () => {
    const file = join(temp(), "a.docx"), text = "Ada Vance\n" + "Rebuilt the billing service so invoices finish before midnight every single day, including holidays";
    const { "word/document.xml": main, ...rest } = { "word/document.xml": `<w:document><w:body>${text.split("\n").map(paragraph).join("")}</w:body></w:document>` };
    writeFileSync(file, zip({ ...rest, "word/document2.xml": main,
      "_rels/.rels": `<Relationships><Relationship Id="1" Type="http://x/extended-properties" Target="docProps/app.xml"/><Relationship Target="/word/document2.xml" Type="http://x/relationships/officeDocument"/></Relationships>` }));
    assert.match((await readResumeFile(file)).text, /^Ada Vance\nRebuilt/);
  });

  it("reads what was typed into a PDF form", async () => {
    const file = join(temp(), "form.pdf");
    writeFileSync(file, pdf(["Application form", "Name, email and a few words about the work that you are proud of, please"], "")
      .replace("/Contents 4 0 R", "/Annots[<</Type/Annot/Subtype/Widget/FT/Tx/T(e)/V(ada@example.com)/Rect[0 0 9 9]>><</Type/Annot/Subtype/Widget/FT/Tx/Ff 8192/T(p)/V(hunter2)/Rect[0 0 9 9]>>]/Contents 4 0 R"), "latin1");
    const { text } = await readResumeFile(file);
    assert.match(text, /ada@example\.com/);
    assert.doesNotMatch(text, /hunter2/);
  });

  it("says when the text of a file can't be read", async () => {
    const file = join(temp(), "a.txt");
    writeFileSync(file, "\u0003\u0004ab\u0015".repeat(60));
    await assert.rejects(readResumeFile(file), /stored in a way/);
  });

  it("reads PDF files", async () => {
    const file = join(temp(), "a b.pdf");
    writeFileSync(file, pdf(["Ada Vance", "ada@example.com (415) 555-0142", "Rebuilt the billing service so invoices finish before midnight every day"], "Gita Nash"), "latin1");
    const { text, author } = await readResumeFile(file);
    assert.match(text, /^Ada Vance\s+ada@example\.com \(415\) 555-0142\s+Rebuilt the billing/);
    assert.equal(author, "Gita Nash");
  });

  it("reads one PDF after another, also after a damaged one", async () => {
    const dir = temp();
    for (const [i, name] of ["Ada Vance", "Paul Ruiz", "Rita Moss"].entries()) writeFileSync(join(dir, `${name}.pdf`), pdf(resume(i, name, `${name[0]}@example.com`).split("\n"), ""), "latin1");
    writeFileSync(join(dir, "Broken.pdf"), "%PDF-1.4 not really");
    const { people, unread } = await readFolder(dir);
    assert.deepEqual([people.map((p) => p.name), unread.map((u) => u.file)], [["Ada Vance", "Paul Ruiz", "Rita Moss"], ["Broken.pdf"]]);
  });

  it("does not let a damaged PDF hide the next one", async () => {
    const dir = temp(), random = new Random(9);
    for (let i = 0; i < 30; i++) {
      const good = pdf(resume(i, "Ada Vance", "ada@example.com").split("\n"), "");
      const bytes = Buffer.from(good, "latin1");
      for (let k = 0; k < 40; k++) bytes[random.int(0, bytes.length - 1)] = random.int(0, 255);
      writeFileSync(join(dir, `${i} a damaged.pdf`), i % 2 ? bytes : bytes.subarray(0, random.int(20, bytes.length)));
      writeFileSync(join(dir, `${i} b good.pdf`), good, "latin1");
    }
    const { people } = await readFolder(dir);
    assert.equal(people.filter((p) => p.id.endsWith("good.pdf")).length, 30);
  });

  it("rebuilds lines from the pieces in a PDF", () => {
    const item = (str: string, x: number, y: number, width: number, hasEOL = false) => ({ str, transform: [10, 0, 0, 10, x, y], width, hasEOL });
    const lines = pageLines([
      item("Ada", 0, 700, 20), item("Vance", 23, 700, 30), item("2019", 300, 700, 20, true), // a date in the margin
      item("Kern", 0, 680, 20), item("ing", 20.5, 680, 15), // one word in two pieces
      item("李", 0, 670, 10), item("明", 20, 670, 10, true), // a spaced-out name
      item("Next line", 0, 660, 40),
    ]).map((l) => l.text);
    assert.deepEqual(lines, ["Ada Vance", "2019", "Kerning", "李明", "Next line"]);
  });

  it("reports what it can't read and carries on", async () => {
    const dir = temp();
    writeFileSync(join(dir, "good.txt"), resume(1, "Ada Vance", "ada@example.com"));
    writeFileSync(join(dir, "bad.docx"), "PK\x05\x06 not really");
    writeFileSync(join(dir, "bomb.docx"), docx("x".repeat(11_000_000)));
    writeFileSync(join(dir, "empty.txt"), " ");
    writeFileSync(join(dir, "old.doc"), "x");
    writeFileSync(join(dir, "Ada Vance cover letter.txt"), resume(2, "Ada Vance", "jobs@employer.example"));
    writeFileSync(join(dir, ".hidden.txt"), resume(3, "No One", ""));
    writeFileSync(join(dir, "bad.pdf"), "%PDF-1.4 not really");
    const { people, unread } = await readFolder(dir);
    assert.deepEqual(people.map((p) => p.id), ["good.txt"]);
    assert.deepEqual(unread.map((u) => u.file).sort(), ["Ada Vance cover letter.txt", "bad.docx", "bad.pdf", "bomb.docx", "empty.txt", "old.doc"]);
  });

  it("finds the name in the file or the file name", () => {
    for (const [file, text, name] of [
      ["AdaVance_Resume_FINAL (2).pdf", "Senior Product Designer\nADA VANCE\nPortland, OR", "ADA VANCE"],
      ["CV.pdf", "Ada Vance, MBA | ada@example.com", "Ada Vance, MBA"],
      ["resume - ada vance.pdf", "Curriculum Vitae\nProfile", "Ada Vance"],
      ["李明_简历.pdf", "李明\n上海", "李明"],
      ["resume.pdf", "Portland, OR\nWork Experience", ""],
    ] as const) assert.equal(guessName(file, text, contactDetails(text).email).name, name, file);
  });

  it("never turns one person's files into two people", async () => {
    const body = writeCv(newCv(new Random(4)), { name: "" });
    for (const [name, mail] of [["Ada Vance", "ada.vance@example.com"], ["Ada Page", "ada.page@example.com"], ["Ada Street", "nightowl77@example.com"]] as const) {
      for (const top of ["Contact\nPortland, Oregon", "Berlin, Germany", "Key Achievements", "New York", "Core Competencies\nTeam Player"]) {
        const dir = temp(), contact = `${mail}\n(415) 555-0142`;
        writeFileSync(join(dir, `${name}.txt`), `${name}\n${contact}\n${body}`);
        writeFileSync(join(dir, "CV.txt"), `${top}\n${name}\n${contact}\n${body}`);
        writeFileSync(join(dir, "Acme Application.txt"), `${top}\n${contact}\n${body}`);
        const { groups } = findGroups((await readFolder(dir)).people);
        assert.deepEqual(groups.filter((g) => g.strength === "strong"), [], `${name} / ${top}`);
      }
    }
  });

  it("is not slowed down by hostile files", async () => {
    const start = Date.now();
    contactDetails(`references${" ".repeat(400_000)}x\n`.repeat(3));
    contactDetails("1 ".repeat(200_000) + "a".repeat(200_000));
    const dir = temp(), header = `<w:hdr>${paragraph("y".repeat(3_000_000))}</w:hdr>`;
    writeFileSync(join(dir, "a.docx"), docx("Ada Vance", Object.fromEntries(Array.from({ length: 200 }, (_, i) => [`word/header${i}.xml`, header]))));
    await readFolder(dir);
    assert.ok(Date.now() - start < 5000, `${Date.now() - start} ms`);
  });

  it("takes the applicant's own details, not dates or a reference's phone", () => {
    assert.deepEqual(contactDetails("Ada Vance\nada@example.com\n2015 - 2020\n05.2015 - 03.2020\nReferences\nPaul Ruiz (415) 555-0142"), { email: "ada@example.com", phone: undefined });
    assert.equal(contactDetails("Zip 97201 | (415)\n555-0142").phone, "(415) 555-0142");
    for (const line of ["Portland, OR 97201 (503) 555-0142", "Portland, OR 97201 503.555.0142 2015 - 2020"]) assert.match(contactDetails(line).phone ?? "", /^\(?503\)?.555.0142$/, line);
    assert.equal(contactDetails("+44 7911 123456").phone, "+44 7911 123456");
  });
});

it("compares a folder from the command line", () => {
  const dir = temp();
  mkdirSync(join(dir, "march"));
  writeFileSync(join(dir, "Ada Vance.txt"), resume(5, "Ada Vance", "ada@example.com (415) 555-0142"));
  writeFileSync(join(dir, "march", "Paul Ruiz.docx"), docx(resume(5, "Paul Ruiz", "paul@example.com 415-555-0142").replace(/&/g, "&amp;").replace(/</g, "&lt;")));
  writeFileSync(join(dir, "Rita Moss.txt"), resume(6, "Rita Moss", "rita@example.com (415) 555-0199"));
  const run = spawnSync(process.execPath, [cli, "scan", dir, "--json"], { encoding: "utf8" });
  const { groups } = JSON.parse(run.stdout) as { groups: { strength: string; members: { name: string }[] }[] };
  assert.deepEqual(groups.map((g) => [g.strength, g.members.map((m) => m.name).sort()]), [["strong", ["Ada Vance", "Paul Ruiz"]]]);
});

it("follows a spreadsheet's resume files, but not outside its folder", async () => {
  const dir = temp(), inner = join(dir, "export"), list = join(inner, "list.csv");
  mkdirSync(inner);
  writeFileSync(join(dir, "secret.txt"), resume(1, "Secret", ""));
  writeFileSync(join(inner, "ada.txt"), resume(1, "Ada Vance", ""));
  const people = parseInput("name,resume file\nAda Vance,ada.txt\nPaul Ruiz,../secret.txt\nRita Moss,missing.txt\n");
  const unread = await attachResumes(people, list);
  assert.deepEqual(people.map((p) => !!p.resume), [true, false, false]);
  assert.deepEqual(unread.map((u) => u.reason), ["outside the spreadsheet's folder", "not found"]);
});

describe("zip files", () => {
  const people = { "Ada Vance.txt": resume(5, "Ada Vance", "ada@example.com (415) 555-0142"), "march/Paul Ruiz.docx": docx(resume(5, "Paul Ruiz", "paul@example.com 415-555-0142").replace(/&/g, "&amp;").replace(/</g, "&lt;")) };

  it("reads the resumes in a zip file, on its own or in a folder", async () => {
    const dir = temp(), file = join(dir, "export.zip");
    writeFileSync(file, zip({ ...people, "李明.txt": resume(6, "李明", "li@example.com"), "march/": "", "__MACOSX/._Ada Vance.txt": "x", "photo.jpg": "x", "list.csv": "name", "more.zip": zip({ "a.txt": "x" }) }));
    for (const path of [file, dir]) {
      const found = await readFolder(path);
      assert.deepEqual(found.people.map((p) => [p.id, p.name]), [["export.zip/Ada Vance.txt", "Ada Vance"], ["export.zip/march/Paul Ruiz.docx", "Paul Ruiz"], ["export.zip/李明.txt", "李明"]]);
      assert.deepEqual(found.unread, [{ file: "export.zip/photo.jpg", reason: ".jpg files are not supported" }, { file: "export.zip/list.csv", reason: "a spreadsheet is checked on its own, so scan the .csv file itself" }, { file: "export.zip/more.zip", reason: "a .zip file inside another one is not opened" }]);
      assert.deepEqual(findGroups(found.people).groups.map((g) => g.strength), ["strong"]);
    }
    const run = spawnSync(process.execPath, [cli, "scan", file], { encoding: "utf8" });
    assert.match(run.stdout, /3 applicants checked/);
  });

  it("survives damaged and hostile zip files", async () => {
    const dir = temp(), good = zip(people), random = new Random(3);
    writeFileSync(join(dir, "bad.zip"), "PK not really");
    writeFileSync(join(dir, "empty.zip"), zip({}));
    writeFileSync(join(dir, "bomb.zip"), zip({ "bomb.txt": "x".repeat(30_000_000) }));
    // It claims to be small
    const liar = zip({ "liar.txt": "x".repeat(30_000_000) });
    liar.writeUInt32LE(10, liar.lastIndexOf(Buffer.from([0x50, 0x4b, 1, 2])) + 24);
    writeFileSync(join(dir, "liar.zip"), liar);
    const locked = zip({ "locked.txt": people["Ada Vance.txt"] });
    locked.writeUInt16LE(1, locked.lastIndexOf(Buffer.from([0x50, 0x4b, 1, 2])) + 8);
    writeFileSync(join(dir, "locked.zip"), locked);
    const { people: none, unread } = await readFolder(dir);
    assert.deepEqual([none, unread.map((u) => u.file).sort()], [[], ["bad.zip", "bomb.zip/bomb.txt", "empty.zip", "liar.zip/liar.txt", "locked.zip/locked.txt"]]);
    for (let i = 0; i < 200; i++) {
      const bytes = Buffer.from(good);
      for (let k = 0; k < 10; k++) bytes[random.int(0, bytes.length - 1)] = random.int(0, 255);
      const file = join(dir, "bad.zip");
      writeFileSync(file, bytes.subarray(0, i % 2 ? bytes.length : random.int(1, bytes.length)));
      await readFolder(file);
    }
  });

  it("keeps every applicant when names repeat or are in an old encoding", async () => {
    const file = join(temp(), "a.zip"), names = ["one.txt", "two.txt", "aaaa.txt", "bbbb.txt"];
    let data = zip(Object.fromEntries(names.map((n, i) => [n, resume(i, `Ada ${["Vance", "Ruiz", "Moss", "Holt"][i]}`, "")])));
    const swap = (from: string, to: Buffer) => { for (let at = data.indexOf(from); at >= 0; at = data.indexOf(from, at + 1)) to.copy(data, at); };
    swap("two.txt", Buffer.from("one.txt"));
    // 李明 and 李娜 in GBK
    swap("aaaa.txt", Buffer.from([0xc0, 0xee, 0xc3, 0xf7])); swap("bbbb.txt", Buffer.from([0xc0, 0xee, 0xc4, 0xc8]));
    writeFileSync(file, data);
    const { people, unread } = await readFolder(file);
    assert.deepEqual([people.length, new Set(people.map((p) => p.id)).size, unread], [4, 4, []]);
    assert.equal(people[1]!.id, "a.zip/one (2).txt");
  });

  it("reads the next zip file after one with a password", async () => {
    const dir = temp(), locked = zip(Object.fromEntries(Array.from({ length: 100 }, (_, i) => [`${i}.txt`, "x"])));
    for (let at = locked.indexOf("PK\x01\x02"); at >= 0; at = locked.indexOf("PK\x01\x02", at + 1)) locked.writeUInt16LE(1, at + 8);
    writeFileSync(join(dir, "a.zip"), locked);
    writeFileSync(join(dir, "b.zip"), zip(people));
    const found = await readFolder(dir);
    assert.deepEqual([found.people.length, found.unread.length, new Set(found.unread.map((u) => u.reason)).size], [2, 100, 1]);
  });

  it("never prints control characters from a file name", () => {
    const file = join(temp(), "a.zip");
    writeFileSync(file, zip({ ...people, "a.x\x1b[8m": "x", "b\x1b[2J.jpg": "x" }));
    const run = spawnSync(process.execPath, [cli, "scan", file], { encoding: "utf8" });
    assert.match(run.stderr, /files are not supported/);
    assert.doesNotMatch(run.stdout + run.stderr, /\x1b/);
  });

  it("does not hand out a view of the whole archive", async () => {
    const data = zip({ "a.txt": "hello" }), at = data.lastIndexOf(Buffer.from([0x50, 0x4b, 1, 2]));
    data.writeUInt16LE(0, at + 10); // stored, not compressed
    const body = await zipEntries(data)[0]!.read(100);
    assert.equal(body.buffer.byteLength, body.length);
  });
});

it("reads .odt files, without comments, deleted text or picture descriptions", async () => {
  const file = join(temp(), "a.odt"), p = (t: string) => `<text:p text:style-name="P1">${t}</text:p>`;
  writeFileSync(file, zip({
    "content.xml": `<office:document-content><office:body><office:text><text:tracked-changes>${p("deleted")}</text:tracked-changes><text:h>Ada Vance</text:h>
      ${p(`Led R&amp;D<text:s text:c="2"/>at <text:span>Example\n Company</text:span><office:annotation>${p("comment")}</office:annotation> for six years`)}<text:p/>
      ${p(`<draw:frame><draw:text-box>${p("Box")}</draw:text-box><svg:desc>photo</svg:desc></draw:frame>One<text:tab/>two<text:line-break/>three, and hired the team that runs it today`)}</office:text></office:body></office:document-content>`,
    "styles.xml": `<office:document-styles><office:styles><style:style/></office:styles><office:master-styles><style:header>${p("ada@example.com")}</style:header></office:master-styles></office:document-styles>`,
    "meta.xml": "<meta:initial-creator>Gita Nash</meta:initial-creator><dc:creator>Someone Else</dc:creator>",
  }));
  const { text, author } = await readResumeFile(file);
  assert.equal(author, "Gita Nash");
  assert.deepEqual(text.split("\n").filter(Boolean), ["ada@example.com", "Ada Vance", "Led R&D  at Example Company for six years", "Box", "One\ttwo", "three, and hired the team that runs it today"]);
});
