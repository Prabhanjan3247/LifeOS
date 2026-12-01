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

export interface JobRequirementAnalysis {
  extractedRequirements: string[];
  matchedSkills: string[];
  missingSkills: string[];
  matchScorePct: number;
  cgpaEligible: boolean | null;
  eligibilityNote: string;
}

export function analyzeJobRequirements(
  jobDescription: string,
  userSkills: Skill[],
  userCgpa?: number | null,
  minCgpa?: number | null
): JobRequirementAnalysis {
  const jdLower = jobDescription.toLowerCase();
  const extracted = COMMON_SKILL_KEYWORDS.filter((kw) => {
    const escaped = kw.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, "i").test(jdLower);
  });

  const userSkillLower = new Set(userSkills.map((s) => s.name.trim().toLowerCase()));
  const matchedSkills: string[] = [];
  const missingSkills: string[] = [];

  for (const req of extracted) {
    if (userSkillLower.has(req.toLowerCase())) {
      matchedSkills.push(req);
    } else {
      missingSkills.push(req);
    }
  }

  const matchScorePct =
    extracted.length > 0 ? Math.round((matchedSkills.length / extracted.length) * 100) : 100;

  let cgpaEligible: boolean | null = null;
  let eligibilityNote = "No minimum CGPA constraint specified.";

  if (minCgpa !== null && minCgpa !== undefined) {
    if (userCgpa === null || userCgpa === undefined) {
      cgpaEligible = null;
      eligibilityNote = `Requires CGPA >= ${minCgpa}. Add AcademicOS semester grades to verify eligibility.`;
    } else if (userCgpa >= minCgpa) {
      cgpaEligible = true;
      eligibilityNote = `Eligible: Your CGPA (${userCgpa.toFixed(2)}) meets minimum (${minCgpa.toFixed(2)}).`;
    } else {
      cgpaEligible = false;
      eligibilityNote = `Below threshold: Your CGPA (${userCgpa.toFixed(2)}) is below ${minCgpa.toFixed(2)}.`;
    }
  }

  return {
    extractedRequirements: extracted,
    matchedSkills,
    missingSkills,
    matchScorePct,
    cgpaEligible,
    eligibilityNote,
  };
}
