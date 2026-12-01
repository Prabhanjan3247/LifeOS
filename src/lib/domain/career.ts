import type { Skill } from "@/types/lifeos";

const COMMON_SKILL_KEYWORDS = [
  "TypeScript",
  "JavaScript",
  "Python",
  "Java",
  "C++",
  "Go",
  "Rust",
  "React",
  "Next.js",
  "Node.js",
  "PostgreSQL",
  "SQL",
  "MongoDB",
  "Redis",
  "Docker",
  "Kubernetes",
  "AWS",
  "GCP",
  "Azure",
  "Tailwind CSS",
  "GraphQL",
  "REST API",
  "System Design",
  "Data Structures",
  "Algorithms",
  "Machine Learning",
  "PyTorch",
  "TensorFlow",
  "RAG",
  "LLM",
  "Git",
  "Linux",
  "Playwright",
  "Vitest",
  "CI/CD",
];

const OPTIONAL_SECTION_MARKERS =
  /\b(optional|nice to have|nice-to-have|preferred|good to have|bonus|plus|desirable)\b/i;
const MANDATORY_SECTION_MARKERS =
  /\b(required|requirements|mandatory|must have|qualifications|core skills)\b/i;

export interface JobRequirementAnalysis {
  extractedRequirements: string[];
  requiredSkills: string[];
  preferredSkills: string[];
  matchedSkills: string[];
  missingSkills: string[];
  preferredMatchedSkills: string[];
  preferredMissingSkills: string[];
  matchScorePct: number;
  preferredMatchScorePct: number;
  extractedMinCgpa: number | null;
  effectiveMinCgpa: number | null;
  cgpaEligible: boolean | null;
  eligibilityNote: string;
}

export function extractMinCgpaFromJd(jobDescription: string): number | null {
  const patterns = [
    /(?:minimum|min\.?|required)\s*cgpa\s*(?:of|:|>=|>|is)?\s*(\d+(?:\.\d{1,2})?)/i,
    /cgpa\s*(?:>=|>|of|:|at\s*least|minimum)?\s*(\d+(?:\.\d{1,2})?)/i,
    /(\d+(?:\.\d{1,2})?)\s*\+?\s*cgpa/i,
  ];
  for (const pat of patterns) {
    const match = jobDescription.match(pat);
    if (match?.[1]) {
      const val = Number.parseFloat(match[1]);
      if (Number.isFinite(val) && val > 0 && val <= 10) {
        return val;
      }
    }
  }
  return null;
}

export function analyzeJobRequirements(
  jobDescription: string,
  userSkills: Skill[],
  actualCgpa?: number | null,
  explicitMinCgpa?: number | null
): JobRequirementAnalysis {
  const lines = jobDescription.split(/[\n.;]+/).map((s) => s.trim()).filter(Boolean);
  const requiredSet = new Set<string>();
  const preferredSet = new Set<string>();

  let currentSectionMode: "required" | "preferred" = "required";

  for (const segment of lines) {
    const hasOpt = OPTIONAL_SECTION_MARKERS.test(segment);
    const hasMand = MANDATORY_SECTION_MARKERS.test(segment);

    // Update section context when line acts as a header or explicitly switches context
    if (hasOpt && !hasMand) currentSectionMode = "preferred";
    else if (hasMand && !hasOpt) currentSectionMode = "required";

    const lineMode: "required" | "preferred" = hasOpt ? "preferred" : hasMand ? "required" : currentSectionMode;

    for (const kw of COMMON_SKILL_KEYWORDS) {
      const escaped = kw.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const regex = new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, "i");
      if (!regex.test(segment)) continue;

      // Avoid matching "Java" inside "JavaScript"
      if (kw === "Java" && /\bjavascript\b/i.test(segment) && !/\bjava\b(?!script)/i.test(segment)) {
        continue;
      }

      if (lineMode === "preferred") {
        if (!requiredSet.has(kw)) preferredSet.add(kw);
      } else {
        requiredSet.add(kw);
        preferredSet.delete(kw);
      }
    }
  }

  const requiredSkills = Array.from(requiredSet);
  const preferredSkills = Array.from(preferredSet);
  const userSkillLower = new Set(userSkills.map((s) => s.name.trim().toLowerCase()));

  const matchedSkills = requiredSkills.filter((r) => userSkillLower.has(r.toLowerCase()));
  const missingSkills = requiredSkills.filter((r) => !userSkillLower.has(r.toLowerCase()));

  const preferredMatchedSkills = preferredSkills.filter((p) => userSkillLower.has(p.toLowerCase()));
  const preferredMissingSkills = preferredSkills.filter((p) => !userSkillLower.has(p.toLowerCase()));

  const matchScorePct =
    requiredSkills.length > 0
      ? Math.round((matchedSkills.length / requiredSkills.length) * 100)
      : 100;

  const preferredMatchScorePct =
    preferredSkills.length > 0
      ? Math.round((preferredMatchedSkills.length / preferredSkills.length) * 100)
      : 100;

  const extractedMinCgpa = extractMinCgpaFromJd(jobDescription);
  const effectiveMinCgpa =
    extractedMinCgpa !== null ? extractedMinCgpa : (explicitMinCgpa ?? null);

  let cgpaEligible: boolean | null = null;
  let eligibilityNote = "No minimum CGPA constraint detected in job description.";

  if (effectiveMinCgpa !== null && effectiveMinCgpa !== undefined) {
    const sourceLabel =
      extractedMinCgpa !== null ? "extracted from JD" : "configured requirement";
    if (actualCgpa === null || actualCgpa === undefined) {
      cgpaEligible = null;
      eligibilityNote = `Requires actual CGPA >= ${effectiveMinCgpa.toFixed(2)} (${sourceLabel}). Record completed course grades in AcademicOS to verify.`;
    } else if (actualCgpa >= effectiveMinCgpa) {
      cgpaEligible = true;
      eligibilityNote = `Eligible: Actual CGPA (${actualCgpa.toFixed(2)}) meets minimum ${effectiveMinCgpa.toFixed(2)} (${sourceLabel}).`;
    } else {
      cgpaEligible = false;
      eligibilityNote = `Below threshold: Actual CGPA (${actualCgpa.toFixed(2)}) is below ${effectiveMinCgpa.toFixed(2)} (${sourceLabel}).`;
    }
  }

  return {
    extractedRequirements: [...requiredSkills, ...preferredSkills],
    requiredSkills,
    preferredSkills,
    matchedSkills,
    missingSkills,
    preferredMatchedSkills,
    preferredMissingSkills,
    matchScorePct,
    preferredMatchScorePct,
    extractedMinCgpa,
    effectiveMinCgpa,
    cgpaEligible,
    eligibilityNote,
  };
}
