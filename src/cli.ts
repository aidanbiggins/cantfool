#!/usr/bin/env node
import { chmodSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { benchMarkdown, runBenchmark } from "./bench.js";
import { findGroups } from "./detect.js";
import { attachResumes, readFolder, unreadSummary, type Unread } from "./files.js";
import { renderHtml } from "./html.js";
import { parseInput } from "./input.js";
import { clean, isMangledPhone } from "./normalize.js";
import { renderText } from "./report.js";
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

function load(path: string): { people: Applicant[]; unread: Unread[] } {
  if (statSync(path).isDirectory()) return readFolder(path);
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(readFileSync(path));
  } catch (error) {
    if (!(error instanceof TypeError)) throw error;
    throw new Error(/\.(pdf|docx?)$/i.test(path) ? "To compare resumes, give the folder they are in." : 'This file is not UTF-8, so names could be misread. In Excel, save it as "CSV UTF-8".');
  }
  const people = parseInput(text);
  const mangled = people.filter((p) => p.phone && isMangledPhone(p.phone)).length;
  if (mangled) console.error(`Warning: skipped ${mangled} phone number(s) that a spreadsheet shortened, like 4.47911E+11. Format the column as text and export again.`);
  return { people, unread: attachResumes(people, path) };
}

function main(): void {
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

  const show = (result: Result, note = "", defaultHtml?: string) => {
    if (values.json) console.log(JSON.stringify(result, null, 2));
    else console.log(renderText(result, !!process.stdout.isTTY && !process.env.NO_COLOR));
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
    show(findGroups(people, { ignore: values.ignore }), "Every person on this page is invented. ", values.json ? undefined : "cantfool-demo.html");
    if (!values.json) console.error(`Now try your own: ${process.env.npm_lifecycle_event === "demo" ? "npm run scan --" : "cantfool scan"} <folder of resumes>`);
  } else if (command === "scan") {
    if (!file || extra.length) throw new Error("Usage: cantfool scan <folder or file>");
    const { people, unread } = load(file);
    // A person's file names can hold control characters
    if (unread.length) console.error(unreadSummary(unread.map((u) => ({ file: clean(u.file), reason: u.reason }))));
    if (!people.length) throw new Error("No applicants found.");
    show(findGroups(people, { ignore: values.ignore }));
  } else if (command === "bench") {
    const result = runBenchmark();
    console.log(values.json ? JSON.stringify(result, null, 2) : benchMarkdown(result));
  } else throw new Error(`Unknown command "${command}". Run cantfool --help.`);
}

try {
  main();
} catch (error) {
  console.error(`cantfool: ${clean(error instanceof Error ? error.message : String(error))}`);
  process.exitCode = 1;
}
