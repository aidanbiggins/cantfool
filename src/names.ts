/** Ways one person's name is written differently, and what people add to it. */

const GENERATION = ["jr", "sr", "ii", "iii", "iv"];
/** Compared without punctuation: "Ph.D." is "phd". */
const CREDENTIALS = new Set([
  ...GENERATION, "mba", "emba", "phd", "edd", "dba", "cpa", "cfa", "cfp", "pmp", "csm", "cissp", "esq", "phr", "sphr", "shrm", "shrmcp", "shrmscp",
  "rn", "bsn", "msn", "msw", "lcsw", "mph",
]);
/** Also real names (Ma, Do, Ba), so only removed after a comma that follows a full name. */
const DEGREES = new Set(["ma", "ms", "msc", "ba", "bs", "bsc", "beng", "meng", "md", "jd", "pe", "do", "dds", "cp", "scp"]);

const key = (word: string) => word.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
const words = (text: string) => text.split(/[\s-]+/).filter(key);

/** "Ada (Addie) Vance, MBA" becomes "Ada Vance". */
export function bareName(name: string): string {
  const [first = "", ...rest] = name.replace(/\([^()]*\)|["“][^"“”]*["”]/g, " ").split(",");
  const isFull = words(first).length > 1;
  const kept = rest.filter((part) => !words(part).every((w) => CREDENTIALS.has(key(w)) || (isFull && DEGREES.has(key(w)))));
  const own = first.split(/\s+/).filter(Boolean);
  while (own.length > 1 && CREDENTIALS.has(key(own.at(-1)!))) own.pop();
  return [own.join(" "), ...kept].join(",") || name;
}

/** "Hiroyuki (Yuki) Tanaka" also goes by "Yuki Tanaka". */
export function preferredName(name: string): string | null {
  const aside = name.match(/^\s*\p{L}[^\s(,"“]*\s+(?:\(\s*([\p{L}\p{M}'’-]+)\s*\)|["“]([\p{L}\p{M}'’-]+)["”])\s+(?=\p{L})/u);
  return aside ? bareName(`${aside[1] ?? aside[2]} ${name.slice(aside[0].length)}`) : null;
}

/** Each line is one name: its full form, short forms and other spellings. Not complete; additions are welcome. */
const SHORT_FORMS = `
abigail abby abbie gail
alexander alex alec sasha xander
alexandra alex sasha lexi
andrew andy drew
angela angie
anthony tony
antonio tony tonio
barbara barb babs
benjamin ben benny
bradley brad
catherine cathy cate kate katie kathy katherine kathryn
charles charlie chuck
christina chris tina christine
christopher chris topher
daniel dan danny
david dave
deborah deb debbie debra
donald don donnie
dorothy dot dottie
edward ed eddie ned ted
eleanor ellie nell nora
elizabeth beth betsy betty eliza liz lizzie elisabeth
eugene gene
frances fran francie
francis frank frankie
francisco paco pancho
frederick fred freddie
gabriel gabe
gerald gerry jerry
gregory greg
guadalupe lupe
harold harry hal
henry hank harry
ignacio nacho
isabella bella izzy
jacob jake
james jim jimmy jamie
janet jan
jeffrey jeff geoffrey geoff
jennifer jen jenny
jessica jess jessie
jesus chuy
john johnny jack
jonathan jon jonny
jose pepe
joseph joe joey
joshua josh
judith judy
katherine kate katie kathy kat kathryn
kenneth ken kenny
kimberly kim
lawrence larry
leonard len lenny leo
leslie les
madeline maddie
margaret maggie meg peg peggy marge
matthew matt
megan meg
melissa mel missy
michael mike mikey mick
mohammed mohamed muhammad mohammad
nathan nate nat
nathaniel nate nat
nicholas nick nicky nicolas
olivia liv livvie
pamela pam
patricia pat patty tricia trish
patrick pat paddy
peter pete
philip phil phillip
raymond ray
rebecca becky becca
richard rick rich ricky dick
robert rob bob bobby robbie
ronald ron ronnie
roberto beto
samantha sam sammy
samuel sam sammy
sarah sara sally
stephen steve stevie steven
steven steve stevie
susan sue susie suzanne
theodore ted teddy theo
theresa terry tess teresa
thomas tom tommy
timothy tim timmy
valerie val
victor vic
victoria vicky tori
vincent vince vinny
virginia ginny
walter walt wally
william bill billy will willy
yekaterina katya ekaterina
zachary zach zack
александр саша
александра саша
алексей леша
анастасия настя
дмитрий дима митя
екатерина катя
елена лена
иван ваня
мария маша
михаил миша
наталья наташа наталия
николай коля
ольга оля
сергей сережа
татьяна таня
`;
const fullNames = new Map<string, Set<string>>();
SHORT_FORMS.trim().split("\n").forEach((line, i) => {
  for (const form of line.split(" ")) fullNames.set(form, (fullNames.get(form) ?? new Set()).add(String(i)));
});

/** "Vance, Ada" becomes "Ada Vance". */
export function givenNameFirst(name: string): string {
  const [family, given, ...more] = bareName(name).split(",");
  return given?.trim() && !more.length ? `${given} ${family}` : name;
}

/** Is one word a short form, another spelling or a typo of the other? Expects folded text. */
export function isVariant(a: string, b: string): boolean {
  const lines = fullNames.get(b);
  if ([...(fullNames.get(a) ?? [])].some((line) => lines?.has(line))) return true;
  // In shorter names, one letter makes a different name: Maria and Mario
  return Math.min(a.length, b.length) >= 7 && oneEditApart(a, b);
}

function oneEditApart(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let start = 0, end = 0;
  while (start < Math.min(a.length, b.length) && a[start] === b[start]) start++;
  while (end < Math.min(a.length, b.length) - start && a.at(-1 - end) === b.at(-1 - end)) end++;
  return Math.max(a.length, b.length) - start - end <= 1;
}
