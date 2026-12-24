# Contributing

**Never include real applicant data**: no names, contact details or resume text, even with parts removed. Invent an example.

The most useful contribution is an innocent situation that cantfool gets wrong.

1. Get the code:

   ```bash
   git clone https://github.com/aidanbiggins/cantfool.git
   cd cantfool
   npm install
   ```

2. Add the situation to `INNOCENT` in [`src/synthetic.ts`](src/synthetic.ts). Copy one that is there and change it. The name at the start and the name inside `g.add(…)` must be the same.
3. Run the tests, then the benchmark. The second command updates [`docs/results.md`](docs/results.md):

   ```bash
   npm test
   npm run bench:save
   ```

4. Commit both files and open a pull request, even if the numbers got worse. Other rows can change by a few percent, because a new scenario also changes the invented people after it.

If you'd rather not write code, [describe the situation](https://github.com/aidanbiggins/cantfool/issues/new/choose) instead.

Changes to the scoring rules need a reason that isn't a better benchmark number. Tune with seeds 1 to 99, never with the published ones.

This is a side project, so an answer can take a while.
