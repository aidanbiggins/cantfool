#!/usr/bin/env node
import { chmodSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { benchMarkdown, runBenchmark } from "./bench.js";
import { findGroups } from "./detect.js";
import { attachResumes, readFolder } from "./files.js";
import { renderHtml } from "./html.js";
import { decodeTable, readTable } from "./input.js";
import { clean, isMangledPhone } from "./normalize.js";
import { renderText } from "./report.js";
import { unreadSummary, type Unread } from "./resume.js";
import { demoPopulation } from "./synthetic.js";
import type { Applicant, Result } from "./types.js";

const HELP = `cantfool: find coordinated job applicants, and see why

  cantfool demo                 Find a hidden group among invented applicants
  cantfool scan <folder>        Compare the resumes in a folder (PDF, Word or text)
  cantfool scan <file>          Check a list of applicants (CSV, JSON or JSON lines)
  cantfool bench                Reproduce the published benchmark

Options
  --html <file>     Also write the evidence graph as a web page
  --json            Print machine-readable results
  --ignore <value>  Value shared for a good reason, such as an agency's phone
                    number, an email domain or an office IP. Repeatable.
  --help, --version

Everything runs on this computer. Nothing is uploaded.
`;

/** Write, and wait until it is written: messages must not land in the middle of a report. */
const print = (text: string) => new Promise<void>((done) => process.stdout.write(`${text}\n`, () => done()));

async function load(path: string): Promise<{ people: Applicant[]; unread: Unread[] }> {
  if (statSync(path).isDirectory()) {
    const live = process.stderr.isTTY;
    const found = await readFolder(path, (done, of) => { if (live && done % 10 === 0) process.stderr.write(`\rReading ${done + 1} of ${of}`); });
    if (live) process.stderr.write("\r\x1b[K");
    return found;
  }
  if (/\.(pdf|docx?)$/i.test(path)) throw new Error("To compare resumes, give the folder they are in.");
  const { people, unused } = readTable(decodeTable(readFileSync(path)));
  if (unused.length) console.error(`Columns not used: ${unused.slice(0, 20).map(clean).join(", ")}${unused.length > 20 ? ", …" : ""}. The README lists the names it knows.`);
  const mangled = people.filter((p) => p.phone && isMangledPhone(p.phone)).length;
  if (mangled) console.error(`Warning: skipped ${mangled} phone number(s) that a spreadsheet shortened, like 4.47911E+11. Format the column as text and export again.`);
  return { people, unread: await attachResumes(people, path) };
}

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      html: { type: "string" }, json: { type: "boolean" }, ignore: { type: "string", multiple: true },
      help: { type: "boolean", short: "h" }, version: { type: "boolean", short: "v" },
    },
  });
  const [command, file, ...extra] = positionals;
  if (values.version) {
    const pkg = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")) as { version: string };
    console.log(pkg.version);
    return;
  }
  if (values.help || !command) { console.log(HELP); return; }

  const show = async (result: Result, note?: string, defaultHtml?: string) => {
    if (values.json) await print(JSON.stringify(result, null, 2));
    else await print(renderText(result, !!process.stdout.isTTY && !process.env.NO_COLOR));
    const target = values.html ?? defaultHtml;
    if (target) {
      // The page holds personal data: readable by this user only
      writeFileSync(target, "", { mode: 0o600 });
      chmodSync(target, 0o600);
      writeFileSync(target, renderHtml(result, note));
      console.error(`Evidence graph: ${resolve(target)}`);
    }
  };

  if (command === "demo") {
    const people = demoPopulation().map(({ ring: _ring, scenario: _scenario, ...applicant }) => applicant);
    await show(findGroups(people, { ignore: values.ignore }), "Every person on this page is invented.", values.json ? undefined : "cantfool-demo.html");
    if (!values.json) console.error(`Now try your own: ${process.env.npm_lifecycle_event === "demo" ? "npm run scan --" : process.env.npm_command === "exec" ? "npx cantfool scan" : "cantfool scan"} <folder of resumes>`);
  } else if (command === "scan") {
    if (!file || extra.length) throw new Error("Usage: cantfool scan <folder or file>");
    const { people, unread } = await load(file);
    // A person's file names can hold control characters
    if (unread.length) console.error(unreadSummary(unread.map((u) => ({ file: clean(u.file), reason: u.reason }))));
    if (!people.length) throw new Error("No applicants found.");
    await show(findGroups(people, { ignore: values.ignore }));
  } else if (command === "bench") {
    const result = runBenchmark();
    console.log(values.json ? JSON.stringify(result, null, 2) : benchMarkdown(result));
  } else throw new Error(`Unknown command "${command}". Run cantfool --help.`);
}

// "cantfool demo | head" closes the output early, which is fine
process.stdout.on("error", (error: NodeJS.ErrnoException) => process.exit(error.code === "EPIPE" ? 0 : 1));
try {
  await main();
} catch (error) {
  console.error(`cantfool: ${clean(error instanceof Error ? error.message : String(error))}`);
  process.exitCode = 1;
}
