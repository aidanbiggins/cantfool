# Limits and fair use

cantfool finds connections between applications. It can't tell you what a connection means.

## What it can't do

- **Verify anyone.** It never says that a person is real, or that they aren't. No findings means no findings.
- **Find someone working alone.** It only compares applicants with each other.
- **Prove a ring that only shares a phone and a network.** An office looks the same, so it stays limited.
- **Find careful groups.** New devices, new numbers and freshly written resumes leave nothing to compare.
- **Tell a very large ring from a template.** Once about 100 people share an edited copy of one resume, some members are missed. Exact copies are still found.
- **Match every phone format.** `+44 7911 123456` and `07911 123456` count as one number, unless a number from another country ends the same way. A local number without its leading zero doesn't match.
- **Read scans or photos of resumes.** They have no text to compare. The report lists them.
- **Always find the right name in a resume.** In a folder, names come from the top of the resume and the file name. Without a clear name it says "(no name)" and won't use a shared email or phone against that person.
- **Download anything.** If a spreadsheet only has links to resumes, they aren't opened. Export the files too, and add them with `--resumes`.
- **Give every resume to the right person.** With `--resumes`, it goes by the file name in the spreadsheet, or the email or phone in the resume. A resume that fits nobody, or several people, is listed and not used.
- **Hide who a report is about from someone who knows.** `--redact` removes names and details, but a colleague may still recognize a group by its size and what it shares.
- **See what you don't collect.** Without device, network or resume data, those checks don't run. The report says so.

## Who it can get wrong

| Situation | What happens |
|---|---|
| Staffing agency submits several people | Limited, also when its recruiter's LinkedIn page is on every resume. Strong if it applies for all of them from one device. Add the agency with `--ignore` |
| Colleagues whose applications give their employer's switchboard as their phone | Limited. A column called "Phone (work)" isn't used for this reason |
| Partners or housemates with different surnames | Limited. Two people working together with fresh resumes look the same, so they are limited too |
| Three or more housemates with different surnames who share a phone and a device | Strong. So are four or more relatives |
| Partners or housemates who also name the same reference | Strong |
| One person who applied under two names, for example before and after a marriage | Limited or strong, like two people |
| Clients of a resume writer who leaves a link to their own page in each resume | Not flagged if the file names the writer as author. Otherwise limited |
| Someone whose old and new name are both on applications with one LinkedIn page | Limited. Strong if they also share a device |
| Shared computer in a library or shelter | Limited. Strong for people who also name the same reference, such as one caseworker |
| Classmates with the same project | Usually not flagged. Occasionally strong if they also share a network or two references |
| Someone whose resume was stolen | Usually limited, inside a strong group. Strong if they also share a network or a reference with that group. They are a victim, not a member |
| People who share a device because they can't afford their own | Limited. This affects poorer applicants more |

Three rules need extra care:

- **Family names.** Relatives are recognized by a shared family name. The tool handles "Vance, Ada", Chinese, Japanese, Korean and Vietnamese order, and pairs like Петров and Петрова. It can miss other customs, such as two Spanish surnames, patronymics, or Chinese names in Latin letters. A separate `last name` column helps. In the other direction, two members of a ring with the same family name can be missed.
- **Short names.** Sam and Samuel, or a one-letter typo in a long first name, count as one person when they also share contact details, a device, a network or a resume. The [list of short names](../src/names.ts) is mostly English, with some Spanish and Russian. Other short names can make one person look like two.
- **Names in two scripts.** If two applications share an email or phone and the names are in different scripts (李明 and Li Ming), cantfool assumes they may be one person and doesn't link them.

The benchmark includes names in six non-Latin scripts to check that they aren't flagged for that reason. It doesn't measure fairness between groups of real people. Nobody should claim that it does.

## How to use it fairly

1. **Never reject anyone automatically.** Have a person look at the evidence first.
2. **Rule out the innocent explanations.** The report lists them for each group.
3. **Ask the applicant.** A short video call settles most cases.
4. **Treat everyone alike.** Run it on all applicants for a role, not on the ones who seem foreign.
5. **Write down why** you decided what you did, and let people contest it.

## Personal data and the law

Everything stays on your computer. The web page works the same way: it reads files inside the browser tab and sends them nowhere. GitHub hosts the page and can see that you visited it, not what you checked. A report you save goes to your downloads folder. The HTML report contains names and shortened contact details, and the terminal version saves it so that only your user account can open it. Delete it when you're done.

Rules on background checks, automated hiring tools, device data and privacy vary by place. Some require notice, consent, an audit or a human decision. Talk to a lawyer before you use this in hiring. This page isn't legal advice.
