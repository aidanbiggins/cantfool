/**
 * Invented applicants for the demo and the benchmark.
 *
 * Every person, employer and resume here is generated. Email addresses use
 * example.com, phone numbers use the reserved 555-01xx range,
 * and IP addresses come from the ranges reserved for documentation or tests.
 */
import type { Applicant } from "./types.js";

export interface Labelled extends Applicant {
  /** Ground truth: which ring this applicant belongs to, or null. */
  ring: string | null;
  scenario: string;
}

export class Random {
  constructor(private state: number) {}
  next(): number {
    this.state = (this.state + 0x6d2b79f5) | 0;
    let t = Math.imul(this.state ^ (this.state >>> 15), 1 | this.state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  int(lo: number, hi: number): number { return lo + Math.floor(this.next() * (hi - lo + 1)); }
  chance(p: number): boolean { return this.next() < p; }
  pick<T>(list: readonly T[]): T { return list[Math.floor(this.next() * list.length)]!; }
  sample<T>(list: readonly T[], k: number): T[] {
    const copy = [...list];
    for (let i = copy.length - 1; i > 0; i--) { const j = this.int(0, i); [copy[i], copy[j]] = [copy[j]!, copy[i]!]; }
    return copy.slice(0, k);
  }
}

const w = (s: string) => s.split(" ");
const FIRST = w("Ada Omar Lena Paul Rita Sven Tina Aria Bram Cleo Dina Egon Hugo Iris Joel Kira Liam Maya Nils Opal Pia Quinn Rosa Seth Tara Uma Victor Wren Xenia Yusuf Zoe Amir Bea Carlos Daria Emil Farah Gita Hana Ivan Jana Kofi Lucia Marek Nadia Oscar Priya Rafael Sana Tomas");
const LAST = w("Vance Brook Gates Moss Holt Ruiz Knox Oduya Marsh Pratt Swift Frey Tann Webb Lowe Quill Bell Lund Stone Park Reyes Novak Silva Okafor Lindqvist Moreau Haddad Kovacs Mensah Iyer Tanaka Weiss Romero Dahl Farrow Osei Petrov Nguyen Castillo Berg Rahman Costa Hale Ibarra Joshi Keller Larsen Mbeki Nash Ortega");
const OTHER_SCRIPTS = ["李 明", "王 伟", "张 秀英", "刘 洋", "陈 静", "Иван Петров", "Олег Сидоров", "Анна Смирнова", "प्रिया शर्मा", "राहुल वर्मा", "محمد حسن", "فاطمة علي", "김 민준", "이 서연", "佐藤 健", "鈴木 花子"];
const COMPANY_A = w("North Bright Blue Iron Cedar Silver Harbor Summit Clear Maple River Stone Copper Falcon Granite Meadow Orbit Pioneer Quartz Willow");
const COMPANY_B = w("wind Labs works path point Systems field Logistics Health Bank gate Media Retail Energy Data line Freight Dental Foods Robotics");
const SCHOOLS = ["Westlake University", "Granite State College", "Harbor Technical Institute", "Northern Plains University", "Bayview College", "Redfern University", "Cedar Valley College", "Lakeshore Institute"];
const VERBS = w("Built Designed Led Migrated Rewrote Maintained Automated Launched Reduced Improved Scaled Replaced Introduced Refactored Debugged Documented Owned Shipped Audited Consolidated");
const THINGS = ["the billing service", "a customer onboarding flow", "nightly data exports", "the search index", "an internal admin console", "the mobile checkout", "a fraud review queue", "the notification pipeline", "a pricing engine", "warehouse reports", "the identity provider", "a partner API", "the deployment scripts", "a feature flag system", "the scheduling backend", "an audit trail", "the support inbox", "a document parser", "the analytics dashboard", "a payments ledger", "the image processing jobs", "a rate limiter", "the content editor", "an inventory sync", "the test harness"];
const TECH = ["in Go and Kafka", "with TypeScript and React", "on Kubernetes", "using Python and Airflow", "in Java and Spring", "with Terraform and AWS", "on PostgreSQL", "using Rust", "with GraphQL", "in Kotlin", "on Oracle Cloud", "using dbt and Snowflake", "with Redis", "in C# and Azure", "using Elixir", "with Django", "on DynamoDB", "in Ruby on Rails", "with Next.js", "using Spark"];
const RESULTS = ["cutting page load time by {n} percent", "serving {n} thousand users a day", "saving the team {n} hours a week", "across {n} regional offices", "bringing incidents down from {n} a month to two", "with {n} engineers in three time zones", "ahead of a {n} day compliance deadline", "handling {n} million events a month", "for {n} enterprise customers", "after {n} user interviews", "raising test coverage to {n} percent", "within a budget of {n} thousand dollars", "replacing {n} manual spreadsheets", "for a launch in {n} countries"];
const SYNONYM: Record<string, string[]> = {
  Built: ["Created", "Developed"], Designed: ["Architected", "Planned"], Led: ["Headed", "Drove"], Migrated: ["Moved", "Ported"],
  Rewrote: ["Rebuilt", "Reworked"], Maintained: ["Supported", "Ran"], Automated: ["Scripted", "Streamlined"], Launched: ["Released", "Rolled out"],
  Reduced: ["Trimmed", "Lowered"], Improved: ["Enhanced", "Upgraded"], Scaled: ["Grew", "Expanded"], serving: ["reaching"], saving: ["freeing up"],
  cutting: ["reducing"], handling: ["processing"], using: ["via"], with: ["alongside"], team: ["group"], customers: ["clients"], users: ["people"], the: ["our"],
};
const TEMPLATE = "PROFESSIONAL PROFILE Motivated professional seeking a challenging position where strong communication skills and attention to detail will contribute to the success of the organization. References available on request. CORE COMPETENCIES team player, problem solving, time management, stakeholder communication, adaptability and continuous learning.";

const bullet = (r: Random) => `${r.pick(VERBS)} ${r.pick(THINGS)} ${r.pick(TECH)}, ${r.pick(RESULTS).replace("{n}", String(r.int(3, 95)))}`;
const company = (r: Random) => `${r.pick(COMPANY_A)}${r.pick(COMPANY_B).replace(/^([A-Z])/, " $1")}`;

export interface Cv { summary: string; jobs: { company: string; title: string; from: number; to: number; bullets: string[] }[]; school: string; skills: string[] }

export function newCv(r: Random): Cv {
  let year = 2025;
  const jobs = Array.from({ length: r.int(2, 3) }, () => {
    const to = year, from = to - r.int(1, 4);
    year = from;
    return { company: company(r), title: r.pick(["Software Engineer", "Senior Software Engineer", "Backend Engineer", "Full Stack Developer", "Data Engineer", "Platform Engineer"]), from, to, bullets: Array.from({ length: r.int(3, 5) }, () => bullet(r)) };
  });
  return { summary: `Engineer with ${r.int(4, 14)} years of experience who ${r.pick(["enjoys", "focuses on", "cares about", "specializes in"])} ${r.pick(["reliable systems", "clear interfaces", "fast feedback", "data quality", "developer tooling"])} and ${r.pick(["small teams", "careful reviews", "good documentation", "mentoring", "steady releases"])}.`, jobs, school: r.pick(SCHOOLS), skills: r.sample(w("Go Python Java TypeScript React Kafka Redis AWS Docker Terraform SQL GraphQL Spark Airflow Kotlin Rust Elixir"), 7) };
}

export function writeCv(cv: Cv, a: { name: string; email?: string; phone?: string }, extra = ""): string {
  return [a.name, `${a.email ?? ""} ${a.phone ?? ""}`, extra, "SUMMARY", cv.summary, "EXPERIENCE",
    ...cv.jobs.flatMap((j) => [`${j.company}, ${j.title}, ${j.from} - ${j.to}`, ...j.bullets.map((b) => `- ${b}`)]),
    "EDUCATION", `${cv.school}, BSc Computer Science`, "SKILLS", cv.skills.join(", ")].filter(Boolean).join("\n");
}

/** Copy a resume the way a ring does: new employers, some bullets replaced, the rest reworded. */
export function disguise(r: Random, cv: Cv, replaced: number, reworded: number): Cv {
  const reword = (s: string) => s.split(" ").map((t) => (r.chance(reworded) && SYNONYM[t] ? r.pick(SYNONYM[t]!) : t)).join(" ");
  return {
    ...cv, summary: r.chance(0.5) ? newCv(r).summary : reword(cv.summary), school: r.pick(SCHOOLS), skills: r.sample(cv.skills, cv.skills.length),
    jobs: cv.jobs.map((j) => ({ ...j, company: company(r), bullets: j.bullets.map((b) => (r.chance(replaced) ? bullet(r) : reword(b))) })),
  };
}

export class World {
  readonly people: Labelled[] = [];
  private used = new Set<string>();
  private rings = 0;
  constructor(readonly r: Random) {}

  name(surname?: string): string {
    for (let i = 0; ; i++) {
      const name = `${this.r.pick(FIRST)} ${surname ?? this.r.pick(LAST)}`;
      if (!this.used.has(name) || i > 500) { this.used.add(name); return name; }
    }
  }
  phone(): string {
    for (;;) {
      const phone = `+1 ${this.r.int(201, 989)} 555 01${String(this.r.int(0, 99)).padStart(2, "0")}`;
      if (!this.used.has(phone)) { this.used.add(phone); return phone; }
    }
  }
  ip(): string { return `198.${this.r.int(18, 19)}.${this.r.int(0, 255)}.${this.r.int(1, 254)}`; }
  device(): string { return Array.from({ length: 4 }, () => this.r.int(0, 65535).toString(16).padStart(4, "0")).join(""); }
  email(name: string): string {
    const parts = name.normalize("NFD").replace(/[^A-Za-z ]/g, "").toLowerCase().trim().split(/\s+/).filter(Boolean);
    return `${parts.join(this.r.pick([".", "", "_"])) || "applicant"}${this.r.int(1, 9999)}@example.com`;
  }
  handle(): string { return `${this.name().replace(" ", "").toLowerCase()}${this.r.int(10, 9999)}`; }
  ref(): string { return this.email(this.name()); }

  add(scenario: string, ring: string | null, given: Partial<Applicant> & { cv?: Cv; extra?: string } = {}): Labelled {
    const { cv = newCv(this.r), extra, ...rest } = given;
    const name = rest.name ?? this.name();
    const base = { email: this.email(name), phone: this.phone(), ip: this.ip(), device: this.device(), references: [this.ref(), this.ref()], ...rest, name };
    const person: Labelled = {
      id: `A${String(this.people.length + 1).padStart(4, "0")}`, resumeAuthor: this.r.chance(0.7) ? name : "Microsoft Office User",
      resume: writeCv(cv, base, extra), ...base, ring, scenario,
    };
    this.people.push(person);
    return person;
  }
  ring(): string { return `ring-${++this.rings}`; }
}

const times = (n: number, f: (i: number) => void) => { for (let i = 0; i < n; i++) f(i); };

/** Coordinated groups, from careless to careful. */
export const RINGS: Record<string, { note: string; make: (g: World) => void }> = {
  "One operator, one laptop": {
    note: "Same device and network, one resume with new employers and a third of the bullets replaced",
    make: (g) => { const id = g.ring(), cv = newCv(g.r), ip = g.ip(), device = g.device(); times(g.r.int(4, 7), () => g.add("One operator, one laptop", id, { ip, device, cv: disguise(g.r, cv, 0.33, 0.2) })); },
  },
  "Shared phone handler": {
    note: "One phone number answers for everyone; separate devices; reworded resumes",
    make: (g) => { const id = g.ring(), cv = newCv(g.r), phone = g.phone(); times(g.r.int(3, 6), () => g.add("Shared phone handler", id, { phone, cv: disguise(g.r, cv, 0.3, 0.4) })); },
  },
  "Laptop farm": {
    note: "25 to 30 applicants on five devices, resumes from three masters",
    make: (g) => {
      const id = g.ring(), masters = [newCv(g.r), newCv(g.r), newCv(g.r)], devices = Array.from({ length: 5 }, () => g.device());
      times(g.r.int(25, 30), (i) => g.add("Laptop farm", id, { device: devices[i % 5]!, cv: disguise(g.r, masters[i % 3]!, 0.3, 0.3) }));
    },
  },
  "Resume mill": {
    note: "Same writer and copied resume, nothing else in common",
    make: (g) => { const id = g.ring(), cv = newCv(g.r), resumeAuthor = g.name(); times(g.r.int(4, 8), () => g.add("Resume mill", id, { resumeAuthor, cv: disguise(g.r, cv, 0.3, 0.3) })); },
  },
  "Shared references": {
    note: "New devices and networks; the same two references and a half-replaced resume",
    make: (g) => { const id = g.ring(), cv = newCv(g.r), references = [g.ref(), g.ref()]; times(g.r.int(3, 6), () => g.add("Shared references", id, { references, cv: disguise(g.r, cv, 0.5, 0.3) })); },
  },
  "AI-rewritten resumes": {
    note: "Fresh resume for every applicant; only the device is shared",
    make: (g) => { const id = g.ring(), device = g.device(), ip = g.ip(); times(g.r.int(3, 6), () => g.add("AI-rewritten resumes", id, { device, ip })); },
  },
  "Call center": {
    note: "One phone number and one network; a separate device and a fresh resume for everyone",
    make: (g) => { const id = g.ring(), phone = g.phone(), ip = g.ip(); times(g.r.int(3, 6), () => g.add("Call center", id, { phone, ip })); },
  },
  "Careful operator": {
    note: "Everything is new except one shared reference",
    make: (g) => { const id = g.ring(), ref = g.ref(); times(g.r.int(3, 5), () => g.add("Careful operator", id, { references: [ref, g.ref()] })); },
  },
  "Reused online profile": {
    note: "Everything is new, and every resume links to the same GitHub page",
    make: (g) => { const id = g.ring(), extra = `github.com/${g.handle()}`; times(g.r.int(3, 6), () => g.add("Reused online profile", id, { extra })); },
  },
};

/** People who look connected and have done nothing wrong. */
export const INNOCENT: Record<string, { note: string; make: (g: World) => void }> = {
  "Relatives": {
    note: "Same surname, home network, laptop and phone",
    make: (g) => { const s = g.r.pick(LAST), ip = g.ip(), device = g.device(), phone = g.phone(); times(2, () => g.add("Relatives", null, { name: g.name(s), ip, device, phone })); },
  },
  "Partners with different surnames": {
    note: "Share a home network and a laptop, and sometimes a phone",
    make: (g) => { const ip = g.ip(), device = g.device(), phone = g.r.chance(0.3) ? g.phone() : undefined; times(2, () => g.add("Partners with different surnames", null, { ip, device, ...(phone ? { phone } : {}) })); },
  },
  "Campus career center": {
    note: "30 students: one network, one template, one PDF author",
    make: (g) => { const ip = g.ip(); times(30, () => g.add("Campus career center", null, { ip, resumeAuthor: "Bayview Careers", extra: TEMPLATE })); },
  },
  "Resume coach": {
    note: "Six clients of one coach: same PDF author, same template",
    make: (g) => { const resumeAuthor = g.name(); times(6, () => g.add("Resume coach", null, { resumeAuthor, extra: TEMPLATE })); },
  },
  "Bootcamp cohort": {
    note: "Eight classmates: same project bullets, same instructor as reference, some on the same network",
    make: (g) => {
      const project = Array.from({ length: 3 }, () => bullet(g.r)), teacher = g.ref(), ip = g.ip();
      times(8, (i) => { const cv = newCv(g.r); cv.jobs[0]!.bullets = [...project, bullet(g.r)]; g.add("Bootcamp cohort", null, { cv, references: [teacher, g.ref()], ...(i < 4 ? { ip } : {}) }); });
    },
  },
  "Former teammates": {
    note: "Three colleagues with one manager as reference and two duties described alike",
    make: (g) => {
      const boss = g.ref(), where = company(g.r), duties = [bullet(g.r), bullet(g.r)];
      times(3, () => { const cv = newCv(g.r); cv.jobs[0]!.company = where; cv.jobs[0]!.bullets.splice(0, 2, ...duties); g.add("Former teammates", null, { cv, references: [boss, g.ref()] }); });
    },
  },
  "Commercial VPN": {
    note: "15 strangers behind one VPN exit",
    make: (g) => { const ip = g.ip(); times(15, () => g.add("Commercial VPN", null, { ip })); },
  },
  "Library computer": {
    note: "Five strangers who applied from the same public computer",
    make: (g) => { const ip = g.ip(), device = g.device(); times(5, () => g.add("Library computer", null, { ip, device })); },
  },
  "Staffing agency": {
    note: "Five people submitted by one agency: its phone, network and PDF author",
    make: (g) => { const phone = g.phone(), ip = g.ip(), resumeAuthor = g.name(); times(5, () => g.add("Staffing agency", null, { phone, ip, resumeAuthor })); },
  },
  "Staffing agency with one laptop": {
    note: "Five people whom one agency applied for from the same laptop: also its phone, network and PDF author",
    make: (g) => { const phone = g.phone(), ip = g.ip(), device = g.device(), resumeAuthor = g.name(); times(5, () => g.add("Staffing agency with one laptop", null, { phone, ip, device, resumeAuthor })); },
  },
  "Copied without knowing": {
    note: "A real person whose resume a ring copied, half the time with their references",
    make: (g) => {
      const cv = newCv(g.r), victim = g.add("Copied without knowing", null, { cv });
      const references = g.r.chance(0.5) ? { references: victim.references! } : {};
      const id = g.ring(), device = g.device(); times(3, () => g.add("Ring that copied a stranger", id, { device, ...references, cv: disguise(g.r, cv, 0.25, 0.2) }));
    },
  },
  "Same common name": {
    note: "Strangers with identical names",
    make: (g) => { const name = g.name(); times(2, () => g.add("Same common name", null, { name })); },
  },
  "Applied twice": {
    note: "One person, two applications, new email address",
    make: (g) => { const name = g.name(), phone = g.phone(), device = g.device(), cv = newCv(g.r); times(2, () => g.add("Applied twice", null, { name, phone, device, cv })); },
  },
  "Applied twice, name written differently": {
    note: "One person, two applications: a short first name, a credential or a typo, and an updated resume",
    make: (g) => {
      const s = g.r.pick(LAST), [a, b] = g.r.pick([[`Samuel ${s}`, `Sam ${s}`], [`Katherine ${s}`, `Katie ${s}`], [`Robert ${s}, MBA`, `Bob ${s}`], [`Savannah ${s}`, `Savanah ${s}`]] as const);
      const phone = g.phone(), device = g.device(), cv = newCv(g.r);
      for (const name of [a, b]) g.add("Applied twice, name written differently", null, { name, phone, device, cv });
    },
  },
  "Relatives with credentials": {
    note: "Same surname, laptop and phone; one writes a degree after the name",
    make: (g) => { const s = g.r.pick(LAST), device = g.device(), phone = g.phone(); for (const name of [`${g.name(s)}, MBA`, g.name(s)]) g.add("Relatives with credentials", null, { name, device, phone }); },
  },
  "Class project link": {
    note: "Eight classmates who link to the same GitHub project, and one of them also to their own page",
    make: (g) => { const owner = g.handle(); times(8, (i) => g.add("Class project link", null, { extra: `https://github.com/${owner}/final-project${i ? "" : ` https://github.com/${owner}`}` })); },
  },
  "Resume writer's link": {
    note: "Six clients of one writer, whose LinkedIn page is in each resume. Half of the files also name the writer as author",
    make: (g) => { const writer = g.name(), extra = `Resume by https://www.linkedin.com/in/${writer.toLowerCase().replace(" ", "-")}`; times(6, (i) => g.add("Resume writer's link", null, { extra, resumeAuthor: i % 2 ? writer : "Microsoft Office User" })); },
  },
  "Names in other scripts": {
    note: "Chinese, Cyrillic, Arabic, Hindi, Korean and Japanese names",
    make: (g) => { for (const name of OTHER_SCRIPTS) g.add("Names in other scripts", null, { name }); },
  },
};

export function benchmarkPopulation(seed: number): Labelled[] {
  const g = new World(new Random(seed));
  for (const s of Object.values(RINGS)) s.make(g);
  for (const s of Object.values(INNOCENT)) s.make(g);
  times(300, () => g.add("Ordinary applicant", null));
  return g.r.sample(g.people, g.people.length);
}

/** A small, readable population: one hidden ring among ordinary and tricky applicants. */
export function demoPopulation(seed = 7): Labelled[] {
  const g = new World(new Random(seed));
  const id = g.ring(), cv = newCv(g.r), devices = [g.device(), g.device()], phone = g.phone(), resumeAuthor = g.name(), ref = g.ref();
  times(6, (i) => g.add("Hidden ring", id, {
    cv: disguise(g.r, cv, 0.3, 0.3), device: devices[i % 2]!,
    ...(i === 1 || i === 4 ? { phone } : {}), ...(i > 2 ? { resumeAuthor } : {}), ...(i === 0 || i === 5 ? { references: [ref, g.ref()] } : {}),
  }));
  for (const key of ["Relatives", "Resume coach", "Library computer", "Former teammates", "Same common name", "Applied twice"]) INNOCENT[key]!.make(g);
  times(60, () => g.add("Ordinary applicant", null));
  const shuffled = g.r.sample(g.people, g.people.length);
  shuffled.forEach((p, i) => (p.id = `A${String(i + 1).padStart(3, "0")}`));
  return shuffled;
}
