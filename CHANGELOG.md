# Changes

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
