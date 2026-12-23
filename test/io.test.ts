import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import net from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { runBenchmark } from "../src/bench.js";
import { findGroups } from "../src/detect.js";
import { renderHtml } from "../src/html.js";
import { parseCsv, parseInput, readTable } from "../src/input.js";
import { email, ip, phone, phoneBook } from "../src/normalize.js";
import { isIPv4, isIPv6, sha256 } from "../src/platform.js";
import { renderText } from "../src/report.js";

const cli = fileURLToPath(new URL("../src/cli.js", import.meta.url));

describe("input", () => {
  it("reads quoted CSV", () => {
    assert.deepEqual(parseCsv('a,b\r\n"x, ""y""\nz",2\r\n\r\n'), [["a", "b"], ['x, "y"\nz', "2"]]);
    assert.throws(() => parseCsv('a\n"open'), /quoted/);
  });
  it("accepts common column names and separators", () => {
    const [a] = parseInput("\uFEFFFirst Name;Last Name;E-mail;IP Address;References\nAda;Vance;a@example.com;8.8.4.4;x@example.com|y@example.com");
    // "E-mail" folds to "email"
    assert.deepEqual([a?.id, a?.name, a?.email, a?.ip, a?.references], ["1", "Ada Vance", "a@example.com", "8.8.4.4", ["x@example.com", "y@example.com"]]);
  });
  it("names the columns it doesn't use", () => {
    const { people, unused } = readTable("Candidate First Name,Candidate Last Name,Primary Email,Source,Email 2\nAda,Vance,a@example.com,Job board,\n");
    assert.deepEqual([people[0]?.name, people[0]?.email, unused], ["Ada Vance", "a@example.com", ["Source"]]);
  });
  it("reads JSON and JSON lines", () => {
    assert.equal(parseInput('[{"name":"Ada","id":7}]')[0]?.id, "7");
    assert.equal(parseInput('{"name":"Ada"}\n{"name":"Bo"}\n').length, 2);
    assert.throws(() => parseInput('[{"email":"x"}]'), /No names/);
  });
});

it("normalizes contact details", () => {
  assert.equal(email("Made.Up.Applicant+jobs@GoogleMail.com"), "madeupapplicant@gmail.com");
  assert.equal(email("jane.doe@example.com"), "jane.doe@example.com");
  assert.equal(phone("+1 (415) 555-0142 ext. 9"), phone("415.555.0142"));
  assert.equal(phone("12345"), null);
  assert.equal(ip("2001:db8:1:2:aaaa::1"), ip("2001:0db8:0001:0002::9"));
  assert.equal(ip("::ffff:8.8.8.8"), "8.8.8.8");
  for (const local of ["10.0.0.1", "127.0.0.1", "::1", "fe80::1", "nonsense"]) assert.equal(ip(local), null, local);
});

it("matches a phone number written with and without its country", () => {
  const all = ["07911 123456", "+44 7911 123456", "+44 (0)7911 123456", "0044 7911 123456", "+1 415 555 0142", "(415) 555-0142"];
  const of = phoneBook(all), values = all.map(of);
  assert.equal(new Set(values.slice(0, 4)).size, 1);
  assert.equal(values[4], values[5]);
  // Two countries fit, so it could be either
  assert.equal(phoneBook(["+44 7911 123456", "+49 7911 123456"])("07911 123456"), "07911123456");
});

it("agrees with Node's own hashing and IP checks", () => {
  for (const text of ["", "abc", "ß李", "a".repeat(55), "a".repeat(56), "a".repeat(64), "b".repeat(1000)]) assert.equal(sha256(text), createHash("sha256").update(text).digest("hex"), text);
  for (const s of ["8.8.8.8", "256.1.1.1", "1.2.3", "1.2.3.4.", "1.2.3.4.5", "01.2.3.4", "", "::", "::1", "1::2::3", "2001:db8::1", "2001:db8:1:2:3:4:5:6", "1:2:3:4:5:6:7", "1:2:3:4:5:6:7:8:9", "::ffff:8.8.8.8", "1:2:3:4:5:6:1.2.3.4", "g::1", ":1", "1:", ":::", "12345::", "fe80::1", "1:2:3:4:5:6:7::"]) {
    assert.equal(isIPv4(s), net.isIPv4(s), `v4 ${s}`);
    assert.equal(isIPv6(s), net.isIPv6(s), `v6 ${s}`);
  }
});

it("escapes hostile input in both reports", () => {
  const evil = '<img src=x onerror=alert(1)>"\x1b[2J\u202e';
  const shared = { device: "<script>1", phone: "4155550142", resumeAuthor: "<b>bold name</b>" };
  const r = findGroups([{ id: evil, name: `Ada ${evil}`, ...shared }, { id: "2", name: "Paul Ruiz", ...shared }]);
  assert.equal(r.groups.length, 1);
  const html = renderHtml(r);
  assert.ok(!html.includes("<img") && !html.includes("<script>1") && !html.includes("<b>bold"));
  assert.ok(!/[\x1b\u202e]/.test(renderText(r, false)));
});

it("runs from the command line and keeps the report private", () => {
  const dir = mkdtempSync(join(tmpdir(), "cantfool-"));
  const run = (...args: string[]) => spawnSync(process.execPath, [cli, ...args], { cwd: dir, encoding: "utf8" });
  const demo = run("demo");
  assert.equal(demo.status, 0, demo.stderr);
  assert.match(demo.stdout, /6 applicants tied together/);
  const page = join(dir, "cantfool-demo.html");
  assert.ok(!/(src|href)=/.test(readFileSync(page, "utf8")));
  if (process.platform !== "win32") assert.equal(statSync(page).mode & 0o077, 0);
  writeFileSync(join(dir, "in.csv"), "name,phone\nAda Vance,4155550142\nPaul Ruiz,4155550142\n");
  assert.equal(JSON.parse(run("scan", "in.csv", "--json").stdout).groups[0].strength, "limited");
  assert.match(run("scan", "in.csv").stdout, /Not checked, because the input has no usable values: .*resume/);
  assert.equal(run("scan", "missing.csv").status, 1);
  assert.equal(run("nonsense").status, 1);
  assert.match(demo.stderr, /: cantfool scan/);
  const npx = spawnSync(process.execPath, [cli, "demo"], { cwd: dir, encoding: "utf8", env: { ...process.env, npm_command: "exec", npm_lifecycle_event: "npx" } });
  assert.match(npx.stderr, /npx cantfool scan/);
});

it("does not get worse on the benchmark", () => {
  const b = runBenchmark([1, 2, 3]);
  assert.ok(b.strong.precision >= 0.8, `precision ${b.strong.precision}`);
  assert.ok(b.strong.recall >= 0.55, `recall ${b.strong.recall}`);
  assert.equal(b.innocent.find((s) => s.name === "Copied without knowing")?.strong, 0);
  assert.equal(b.innocent.find((s) => s.name === "Names in other scripts")?.strong, 0);
});
