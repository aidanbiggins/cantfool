# Changes

## 0.6.1

The scoring rules and the benchmark results are the same as in 0.6.0.

- **Dates stay in the resume lines of the report.** A range such as "2015-2019" was left out like a phone number, so the same job with different dates looked identical. Who is connected and the benchmark results don't change.

## 0.6.0

The scoring rules and the benchmark results are the same as in 0.5.1.

- **See the group come out of the crowd.** On the web page, everyone starts as a dot. The connections that were found appear one kind at a time, and the connected people come together into the graph. It takes about four seconds, a click or a key skips it, and it doesn't play for people who prefer less motion. Only connections in the report are shown. When there is strong evidence, people with only limited evidence stay in the crowd.
- **Click a line to see what is behind it**, on the web page and in saved reports. A line to matching resumes opens those two resumes. It works with the keyboard too.
- **Fewer false connections by resume author.** Files made with `docx.js`, and files with a random ID as their author, don't connect applicants.
- The example on the web page counts people, not applications: 85 instead of 86.

## 0.5.1

- **Files made with `python-docx` or `docx` don't connect applicants.** Those libraries leave their own name in the author field, and many resume tools and AI assistants use them. The names were on the list to ignore, but their hyphens kept them from matching.

## 0.5.0

- **Exports from hiring systems.** cantfool knows the headings that Greenhouse, Lever, Ashby, Workable and LinkedIn Talent Hub document, and form questions such as "What is your full name?". It finds the headings below a title.
- **Several emails or phones per person**, in one cell or in several columns. Before, a cell with two of them matched nobody, and a second column was left out.
- **Someone who applied for several jobs is one person in the report.** Before, three people with four applications each were shown as twelve applicants.
- **Fewer missed copies.** When people applied many times, their own resumes made a copied text look like a common template, and more than 60 applications with one phone or device could hide who else used it. In the benchmark, this changes 5 of 9,767 applicants, all of them ring members. The headline numbers stay the same.
- A `resume` column can hold file names. `--resumes` also uses them to find each person's resume. If the column only has links, cantfool says so and doesn't open them.
- Excel's "Unicode Text" files are read.
- **Library:** `email` and `phone` can hold several values, and members have a `person` that is the same for all applications of one person.

## 0.4.0

- **New evidence: the same LinkedIn, GitHub or GitLab page under different names.** Links are read from resumes, also when they are behind a word such as "LinkedIn", and from spreadsheet columns. It is worth three points and belongs to the resume, so on its own it stays limited, and someone whose resume was copied together with its link stays limited too.
- One person who applied twice is also recognized by their profile page.
- **The benchmark changed, because it has three new scenarios:** a ring that reuses one profile, classmates who link to one project, and clients of a resume writer. The new ring can only be limited, which lowers the recall of strong evidence to 55%. In the scenarios that were there before, the rules give the same results as in 0.3.0.
- **Library:** applicants can have `profiles`, and evidence can have the kind `profile`.

## 0.3.0

The scoring rules and the benchmark results are the same as in 0.2.2.

- **Resumes side by side.** The report shows the matching lines of two resumes next to each other, with the words that differ underlined. Before, it showed one line.
- **Excel files.** `.xlsx` files are read as they are.
- **A list and a pile of resumes.** `--resumes <folder or .zip>` gives each resume to the person whose email or phone is in it. On the web page, drop both together.
- **Several folders or lists at once**, such as last month's and this month's: `cantfool scan march april`.
- **The sum is visible.** The report shows everyone's points, and why evidence is only limited.
- `--csv` saves the connected applicants as a spreadsheet. `--redact` leaves out names, details and resume text.
- The web page shows a real result first, stays responsive with thousands of applicants, and can save a spreadsheet or a report without names.
- **Library:** new are `readTableFile`, `matchFolder`, `redact` and `renderCsv`. Members have `points` and `reason`, and resume evidence has `pairs`.

## 0.2.2

The scoring rules and the benchmark results are the same as in 0.2.1.

- **`.zip` files.** Scan one directly, drop it on the web page, or leave it in a folder of resumes. Nothing is unpacked to your disk.
- `.odt` files, as LibreOffice saves them, are read.
- With a Node.js version that is too old, cantfool says so. Before, it called good PDFs damaged.
- For files it can't read, it says what to save them as.
- [CONTRIBUTING.md](https://github.com/aidanbiggins/cantfool/blob/main/CONTRIBUTING.md) shows how to add a situation it gets wrong, and `npm run bench:save` updates the published results.

## 0.2.1

The benchmark results are the same as in 0.2.0.

- Word files saved by Word on the web are read. Some store their text under another name and looked empty.
- Text typed into PDF form fields is read.
- **Fewer innocent people marked strong.** Someone whose resume was copied, and who shares a laptop with a person outside the ring, is now limited. So is one person who applied twice. 李明 and Li Ming with one email are never linked, as the documentation promised.
- "Desktop", a browser name or a number that Excel shortened no longer counts as a shared device, and "See resume" no longer counts as a shared reference.
- `--ignore` accepts a phone number in either format.
- `--json` no longer contains a code from which a hidden phone number could be worked out.
- The columns `Name` and `Surname` are read together, and a second email or phone column that isn't used is listed.
- Invisible characters don't hide a copied resume, and `Ada <ada@example.com>` is the same address as `ada@example.com`.
- A hostile PDF can't freeze the web page. The page works better with a keyboard and a screen reader, and the lines in the graph are easier to see.
- [LIMITS.md](https://github.com/aidanbiggins/cantfool/blob/main/docs/LIMITS.md) names more situations in which innocent people are flagged.
- A PDF whose font scrambles its text is now listed as unreadable instead of being compared.

## 0.2.0

- **A web page.** Drop in resumes or a spreadsheet at [aidanbiggins.github.io/cantfool](https://aidanbiggins.github.io/cantfool/). Files are read in the browser and not uploaded.
- **PDFs work without another program.** `pdftotext` is no longer needed.
- `07911 123456` and `+44 7911 123456` are now the same phone number.
- More column names are recognized, and the columns that aren't used are listed.
- The report works on phones, shows file names instead of cut-off paths, lists people who applied twice, and says when a graph leaves evidence out.
- The demo's last line now shows a command that works with `npx`, and messages no longer land in the middle of a report.
- **Library:** `readFolder` and `readResumeFile` now return promises. `findGroups` hasn't changed.

The scoring rules and the benchmark results are the same as in 0.1.0.

## 0.1.0

First release.
