import { chmodSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import { parseArgs } from "node:util";
import { benchMarkdown, runBenchmark } from "./bench.js";
import { findGroups } from "./detect.js";
import { attachResumes, matchFolder, readFolder } from "./files.js";
import { renderHtml } from "./html.js";
import { readTableFile } from "./input.js";
import { clean, isMangledPhone } from "./normalize.js";
import { renderText } from "./report.js";
import { stillUnread, unreadSummary, type Unread } from "./resume.js";
import { redact, renderCsv } from "./share.js";
import { demoPopulation } from "./synthetic.js";
import type { Applicant, Result } from "./types.js";

const HELP = `cantfool: find coordinated job applicants, and see why

  cantfool demo                 Find a hidden group among invented applicants
  cantfool scan <folder>        Compare the resumes in a folder or .zip file (PDF, Word, .odt or text)
  cantfool scan <file>          Check a list of applicants (Excel, CSV, JSON or JSON lines)
  cantfool scan <one> <two>     Compare several folders or files with each other
  cantfool bench                Reproduce the published benchmark

Options
  --html <file>     Also write the evidence graph as a web page
  --csv <file>      Also write the connected applicants as a spreadsheet
  --resumes <path>  Folder or .zip file with the resumes of the people in the list,
                    found by file name, email or phone
  --redact          Leave out names, details and resume text, to share a result
  --json            Print machine-readable results
  --ignore <value>  Value shared for a good reason, such as an agency's phone
                    number, an email domain or an office IP. Repeatable.
  --help, --version

Everything runs on this computer. Nothing is uploaded.
`;

/** Write, and wait until it is written: messages must not land in the middle of a report. */
const print = (text: string) => new Promise<void>((done) => process.stdout.write(`${text}\n`, () => done()));

/** Show progress on one line, and remove it afterwards. */
async function watched<T>(work: (progress: (done: number, of: number) => void) => Promise<T>): Promise<T> {
  const live = process.stderr.isTTY;
  try {
    return await work((done, of) => { if (live && done % 10 === 0) process.stderr.write(`\rReading ${done + 1} of ${of}`); });
  } finally {
    if (live) process.stderr.write("\r\x1b[K");
  }
}

/** Lists can use the same ids, so with several of them each id starts with where it is from. */
async function loadAll(paths: string[], resumes?: string): Promise<{ people: Applicant[]; unread: Unread[] }> {
  if (paths.length === 1) return load(paths[0]!, resumes);
  if (resumes) throw new Error("--resumes works with one spreadsheet at a time.");
  const people: Applicant[] = [], unread: Unread[] = [], used = new Set<string>();
  if (new Set(paths.map((p) => resolve(p))).size < paths.length) throw new Error("The same folder or file is named twice.");
  for (const path of paths) {
    const base = basename(resolve(path));
    let from = base;
    for (let k = 2; used.has(from); k++) from = `${base} (${k})`;
    used.add(from);
    const found = await load(path);
    for (const p of found.people) people.push({ ...p, id: `${from}/${p.id}` });
    for (const u of found.unread) unread.push({ ...u, file: `${from}/${u.file}` });
  }
  return { people, unread };
}

async function load(path: string, resumes?: string): Promise<{ people: Applicant[]; unread: Unread[] }> {
  if (statSync(path).isDirectory() || /\.zip$/i.test(path)) {
    if (resumes) throw new Error("--resumes goes with a spreadsheet. To compare two folders, name both: cantfool scan <one> <two>");
    return watched((progress) => readFolder(path, progress));
  }
  if (/\.(pdf|docx?|odt|rtf|pages)$/i.test(path)) throw new Error("To compare resumes, give the folder they are in.");
  const { people, unused, others } = await readTableFile(readFileSync(path));
  if (others.length) console.error(`Only the first sheet was read. Not checked: ${others.slice(0, 10).map(clean).join(", ")}${others.length > 10 ? ", …" : ""}.`);
  if (unused.length) console.error(`Columns not used: ${unused.slice(0, 20).map(clean).join(", ")}${unused.length > 20 ? ", …" : ""}. The README lists the names it knows.`);
  const mangled = people.filter((p) => p.phone && isMangledPhone(p.phone)).length;
  if (mangled) console.error(`Warning: skipped ${mangled} phone number(s) that a spreadsheet shortened, like 4.47911E+11. Format the column as text and export again.`);
  let unread = await attachResumes(people, path);
  if (resumes) {
    const found = await watched((progress) => matchFolder(people, resumes, progress));
    console.error(`Found the resumes of ${people.filter((p) => p.resume).length} of ${people.length} applicants.`);
    unread = [...stillUnread(unread, people), ...found.unread];
  }
  return { people, unread };
}

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      html: { type: "string" }, json: { type: "boolean" }, csv: { type: "string" }, resumes: { type: "string" }, redact: { type: "boolean" }, ignore: { type: "string", multiple: true },
      help: { type: "boolean", short: "h" }, version: { type: "boolean", short: "v" },
    },
  });
  const [command, ...files] = positionals;
  if (values.version) {
    const pkg = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")) as { version: string };
    console.log(pkg.version);
    return;
  }
  if (values.help || !command) { console.log(HELP); return; }

  /** These hold personal data: readable by this user only. */
  const save = (target: string, text: string) => {
    writeFileSync(target, "", { mode: 0o600 });
    chmodSync(target, 0o600);
    writeFileSync(target, text);
  };
  const show = async (all: Result, note?: string, defaultHtml?: string) => {
    const result = values.redact ? redact(all) : all;
    if (values.redact) note ??= "Names, contact details and resume text were left out.";
    if (values.json) await print(JSON.stringify(result, null, 2));
    else await print(renderText(result, !!process.stdout.isTTY && !process.env.NO_COLOR));
    const target = values.html ?? defaultHtml;
    if (target) {
      save(target, renderHtml(result, note));
      console.error(`Evidence graph: ${resolve(target)}`);
    }
    if (values.csv) {
      save(values.csv, renderCsv(result));
      console.error(`Spreadsheet: ${resolve(values.csv)}`);
    }
  };

  if (command === "demo") {
    const people = demoPopulation().map(({ ring: _ring, scenario: _scenario, ...applicant }) => applicant);
    await show(findGroups(people, { ignore: values.ignore }), "Every person on this page is invented.", values.json ? undefined : "cantfool-demo.html");
    if (!values.json) console.error(`Now try your own: ${process.env.npm_lifecycle_event === "demo" ? "npm run scan --" : process.env.npm_command === "exec" ? "npx cantfool scan" : "cantfool scan"} <folder of resumes>`);
  } else if (command === "scan") {
    if (!files.length) throw new Error("Usage: cantfool scan <folder or file>");
    const { people, unread } = await loadAll(files, values.resumes);
    if (unread.length) console.error(unreadSummary(unread, !values.redact));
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
