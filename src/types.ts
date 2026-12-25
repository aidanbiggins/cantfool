/** One application. Only `id` and `name` are required; more fields mean more evidence. */
export interface Applicant {
  id: string;
  name: string;
  /** Set when your data has it separately. Used to recognize relatives. */
  surname?: string;
  /** Someone can have several, separated by commas, semicolons or line breaks. The same goes for phone numbers. */
  email?: string;
  phone?: string;
  /** Plain text of the resume. */
  resume?: string;
  /** Author field of the resume file. */
  resumeAuthor?: string;
  ip?: string;
  /** Any stable device identifier your application form records. */
  device?: string;
  /** Emails, phone numbers or names of references. */
  references?: string[];
  /** Links to their own LinkedIn, GitHub or GitLab page. Without this, they are looked up in the resume. */
  profiles?: string[];
}

export type EvidenceKind = "email" | "phone" | "device" | "ip" | "resume" | "author" | "profile" | "reference";

/**
 * Evidence kinds that tend to go together count once. Two people on one laptop
 * also share an IP address; that is one fact, not two.
 */
export type Family = "contact" | "connection" | "document" | "reference";

export const FAMILY: Record<EvidenceKind, Family> = {
  email: "contact",
  phone: "contact",
  device: "connection",
  ip: "connection",
  resume: "document",
  author: "document",
  // The link is in the resume, so whoever copies a resume copies it too. That is one fact, not two.
  profile: "document",
  reference: "reference",
};

export interface Evidence {
  kind: EvidenceKind;
  points: number;
  /** Masked value, safe to print. */
  detail: string;
  /** Identifies the shared value within one result. Another run can number it differently. */
  key: string;
  /** Applicant IDs this evidence connects. */
  applicants: string[];
  /** For resumes: one matching line, as written by each of two applicants. */
  example?: [string, string];
  /** For resumes: which two were compared, and the lines they share. Large clusters show their closest pairs. */
  pairs?: ResumePair[];
}

export interface ResumePair {
  applicants: [string, string];
  /** Share of the shorter resume's lines that match, in percent. */
  overlap: number;
  /** How many lines match. `lines` has at most twelve of them. */
  matched: number;
  /** The same statement as each of the two wrote it, in resume order. */
  lines: [string, string][];
}

export interface Member {
  id: string;
  /** The same for all applications of one person: the id of one of them. */
  person: string;
  name: string;
  /** "strong": tied in by two independent kinds of evidence. "limited": by one. */
  strength: "strong" | "limited";
  families: Family[];
  /** What each family is worth for this person. The rules add these up. */
  points: Partial<Record<Family, number>>;
  /** Why the evidence is only limited. */
  reason?: string;
}

export interface Group {
  id: string;
  /** The strength of its best-supported members. */
  strength: "strong" | "limited";
  members: Member[];
  evidence: Evidence[];
  /** Innocent explanations worth ruling out first, given this evidence. */
  consider: string[];
}

export interface Repeat {
  name: string;
  applicants: string[];
}

export interface Result {
  applicants: number;
  groups: Group[];
  /** The same person applying more than once. Not a concern in itself. */
  repeats: Repeat[];
  /** What the input did and did not allow us to check. */
  coverage: Record<EvidenceKind, number>;
}

export interface Options {
  /**
   * Values that are known to be shared for a good reason: a staffing agency's
   * email domain or phone number, your office IP address.
   */
  ignore?: string[];
}
