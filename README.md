# cantfool

**Find job applicants who are secretly the same operation, and see exactly why.**

Some fake applicants come in groups: one operator, one laptop, one resume rewritten six times under six names. Each application looks fine alone. The connection only shows when you compare them.

cantfool compares them. It runs on your computer, needs no account or API key, and shows its evidence for every connection it reports.

**[Try it in your browser](https://aidanbiggins.github.io/cantfool/)**: drop in resumes, or look at an example. Nothing to install, and your files never leave your computer.

Or from a terminal:

```bash
npx cantfool demo
```

![85 applicants as dots. Lines appear between the ones who share a resume, a device, a phone or a reference, and six people come together into a graph](web/reveal.gif)

Every line is something two or more of them share. Click one to see what is behind it.

When resumes match, it puts the matching lines next to each other, so you can judge for yourself:

![Two resumes side by side with the same statements, and the few words that differ underlined](docs/comparison.png)

**Use at your own risk.** This is a published side project, not a product. There is no support and no promise of updates.

The demo hides six connected applicants among 79 others, some of whom look guilty and aren't: relatives on one laptop, clients of one resume coach, strangers at a library computer. Everyone in it is invented.

The terminal version needs [Node.js](https://nodejs.org) 22.13 or newer.

## Check your own applicants

### A folder of resumes

```bash
npx cantfool scan /path/to/resumes --html report.html
```

It reads PDF, Word (`.docx`), `.odt` and text files, also inside a `.zip` file, takes each person's name, email, phone and LinkedIn or GitHub page from their resume, and compares everyone.

If your hiring system gave you a `.zip` file, scan it as it is: `npx cantfool scan resumes.zip`. Nothing is unpacked to your disk.

Files it can't read, such as scans, are listed. They are never counted as evidence.

To compare this month's applicants with last month's, name both folders: `npx cantfool scan march april`.

### A spreadsheet

If your application form records devices, networks or references, a list finds more:

```bash
npx cantfool scan applicants.xlsx --html report.html
```

Excel (`.xlsx`), CSV, a JSON array or JSON lines. If you have an old `.xls` file, which Greenhouse may send, open it and save it as `.xlsx`. From an Excel file, it reads the first sheet that isn't hidden or empty. Only a name is required. Each extra column lets it check more. There is an [example](examples/applicants.csv) to copy.

An export from Greenhouse, Lever, Ashby, Workable, LinkedIn Talent Hub or a form needs no renaming. cantfool knows the headings that those systems document, finds them below a title, and reads several emails or phones in one cell. These headings come from public help pages, not from real accounts, so check the line that says which columns weren't used.

| Column | Example |
|---|---|
| `name`, or `first name` and `last name` | Ada Vance |
| `id` | A-1042 |
| `email`, `phone` | Several are fine, separated by `;` or in columns of their own |
| `resume`, or `resume file` | The resume as plain text, or a file next to the spreadsheet |
| `resume author` | The author field of the file |
| `linkedin`, `github` | Address of their page |
| `ip`, `device` | From your application form |
| `references` | Emails, phones or names, separated by `;` |

If you use CSV, save it as "CSV UTF-8". Format phone numbers as text, or Excel drops the zero at the start.

If you have the resumes too, in a folder or `.zip` file, add them. Each one goes to the person whose row names the file, or whose email or phone is in it:

```bash
npx cantfool scan applicants.xlsx --resumes resumes.zip --html report.html
```

It says which columns it didn't use, and which checks it couldn't run because the data wasn't there.

If applicants share something for a good reason, say so:

```bash
npx cantfool scan applicants.csv --ignore agency.example --ignore "+1 415 555 0142"
```

### Keep or share a result

- `--html report.html` saves the evidence graph and the resumes side by side.
- `--csv groups.csv` saves everyone who is connected as a spreadsheet, with the points and the reason.
- `--redact` leaves out names, contact details, file names and resume text. Use it to ask someone else for an opinion, or to report a wrong result.
- `--json` is for other programs.

## Set it up with Claude Code

If you'd rather not do this by hand, paste this into Claude Code:

```text
Help me check a list of job applicants with cantfool (https://github.com/aidanbiggins/cantfool).
1. Check that I have Node.js 22.13 or newer. If not, tell me how to install it.
2. Run "npx cantfool demo" and explain the result.
3. Read README.md and docs/LIMITS.md in that repository.
4. Ask me whether I have a folder of resumes or a spreadsheet, and where it is. For a spreadsheet,
   look only at its column names, not at the people in it, and tell me which columns to rename in a
   copy. Don't open the resumes.
5. Give me the scan command so I can run it myself, and explain how to read the report.
Never upload the file, never commit it, and never suggest rejecting someone because of a result.
```

## How it decides

There is no model and no hidden score. Shared evidence is worth points:

| Evidence | Points | Family |
|---|---|---|
| Same email or phone | 3 | Contact details |
| Same device | 3 | Device and network |
| Same network | 1 | Device and network |
| At least half of the resume's lines match | 3 | Resume |
| At least 35% of the lines match | 2 | Resume |
| Same LinkedIn, GitHub or GitLab page | 3 | Resume |
| Same resume author, not the applicant | 1 | Resume |
| Each shared reference, up to two | 1 | References |

1. Each family counts once, at its highest value. A shared laptop implies a shared network, so that's one fact, not two.
2. Three points link two applicants. Linked applicants form a group.
3. A member has **strong** evidence when at least two families, worth four points or more, tie them to the group, and one of them is contact details or a device or network. Anything less is **limited**: worth a question, not a finding.
4. One home or one office explains a shared phone, network and resume author. So strong evidence also needs a copied resume, a shared reference, a shared profile link together with a device, or the same three or more people sharing both a phone or email and a device.

Other rules protect people who did nothing wrong:

- A profile link counts as part of the resume, because whoever copies a resume copies its links. Links to a project, placeholders like `linkedin.com/in/your-name`, links under a References heading and a resume writer's own page are left out.
- Networks, resume authors and references shared by more than ten people are ignored.
- Three similar lines are not a copied resume, unless the whole text is the same. In real resumes, strangers often share that many.
- Wording that appears in many resumes, such as a template, loses weight.
- Up to three people who seem to have the same family name are treated as relatives when they share a phone or laptop, unless they also share a resume or a profile link.
- One person applying twice, or for ten jobs, is one person, also when they write "Sam" once and "Samuel, MBA" the next time. Names are compared in any script.
- When a ring copies a stranger's resume, the stranger stays in the limited tier, also when they share a laptop with someone at home. If they share a network or a reference with the ring too, they can end up strong.

All of it is in [`src/detect.ts`](src/detect.ts).

## How well it works

Tested on 9,767 invented applicants, 1,367 of them in rings, using random seeds that weren't used for tuning:

| What counts as flagged | Precision | Recall |
|---|---|---|
| **Strong evidence** | 87% | 55% |
| Strong or limited evidence | 73% | 90% |
| Baseline: same email, phone or device | 68% | 73% |

In plain terms: of the people marked strong, 13% were innocent, and 45% of ring members weren't marked strong.

- **It misses careful operators.** With new devices, new phones and freshly written resumes, there's nothing to find.
- **It wrongly flags a staffing agency that applies for everyone from one laptop**, until you add the agency with `--ignore`. That looks exactly like a ring.

These numbers come from scenarios written for this project, so they show how the rules behave, not how often you'll see each case. Real applicants will differ. [Every scenario is listed](docs/results.md), and `npx cantfool bench` reproduces the table.

### On real resumes

Invented resumes are tidier than real ones, so the resume comparison was also run on 10,000 real, anonymized CVs from the [Djinni Recruitment Dataset](https://huggingface.co/datasets/lang-uk/recruitment-dataset-candidate-profiles-english) (MIT license, [paper](https://aclanthology.org/2024.unlp-1.2/)). They weren't used to choose the rules.

It connected 46 of them, in 22 small groups, all as limited evidence. The matching lines we looked at were nearly all word-for-word copies, so these are probably people with two profiles or people who copied. The dataset doesn't say which. It has no phones, devices or networks, so this only tests resumes.

That was before profile links counted. With them, 10,000 other CVs from the same dataset gave exactly the same groups as without. Of all 210,250 CVs, 199 have a profile link that can be used, and no two of those share one.

### What has and hasn't been tested

Tested: the automated tests on Linux and Windows with Node 22, 24 and 26 and on macOS with Node 24, the demo, the benchmark, and folders of invented PDF and `.docx` resumes in several layouts, in Latin, Chinese and Cyrillic script. The PDF reader was also compared with `pdftotext` on 48 PDFs made by Chrome, macOS, LaTeX and Typst: leaving out one damaged file and one scan, both found the same email and phone in all 46, and the same name in 45. It was also run on public test files from other projects: 469 Word files, 308 of them saved by Word itself, and 1,876 PDFs, many of them made to break PDF readers. For 453 of the Word files it found what macOS finds. For 132 of 137 `.odt` files it found what macOS finds. Of 323 public Excel files that could be compared, 283 of them saved by Excel, 313 gave the same cells as [openpyxl](https://openpyxl.readthedocs.io). For 60 public Google Sheets, the Excel export gave the same text as Google's own CSV export. Only 15 PDFs saved by Word had enough text to compare, and those matched. The web page was tested in Chrome, Firefox and Safari's engine (WebKit).

Not tested: spreadsheets exported by Numbers, exports from real hiring system accounts, a real hiring pipeline with real rings in it, or lists longer than 20,000 applicants. 20,000 invented applicants took about 25 seconds and 0.9 GB of memory on one Mac.

## Before you use this on real people

Read [LIMITS.md](docs/LIMITS.md). In short: a connection is a reason to talk to someone, never a reason to reject them.

## Use it as a library

```bash
npm install cantfool
```

```ts
import { findGroups } from "cantfool";

const { groups } = findGroups([
  { id: "1", name: "Ada Vance", phone: "+1 415 555 0142", device: "d18a77" },
  { id: "2", name: "Paul Ruiz", phone: "(415) 555-0142", device: "d18a77" },
  { id: "3", name: "Rita Moss", phone: "415.555.0142", device: "d18a77" },
]);
groups[0].strength; // "strong"
```

`readFolder` and `readResumeFile` read resumes from disk, and `readTableFile` reads a spreadsheet. They return promises. `redact` and `renderCsv` turn a result into something to share.

## Contribute

The most useful contribution is an innocent situation that cantfool gets wrong. [CONTRIBUTING.md](CONTRIBUTING.md) shows how to add one, and pull requests that make the numbers worse are welcome. Never include real applicant data. Report security problems [privately](SECURITY.md).

`npm run site` builds the web page into `dist/site`.

It installs nothing else. [pdf.js](https://github.com/mozilla/pdf.js) by Mozilla, which reads the PDFs, is included under its Apache 2.0 license. cantfool itself is under the MIT license.
