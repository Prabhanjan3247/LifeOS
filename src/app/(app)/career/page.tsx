"use client";

import * as React from "react";
import { toast } from "sonner";
import { Briefcase, CheckCircle2, Code2, Plus, Sparkles, XCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import type { JobApplication, PortfolioProject, Skill } from "@/types/lifeos";

interface EnrichedJob extends JobApplication {
  analysis: {
    extractedRequirements: string[];
    matchedSkills: string[];
    missingSkills: string[];
    matchScorePct: number;
    cgpaEligible: boolean | null;
    eligibilityNote: string;
  };
}

export default function CareerPage() {
  const [jobs, setJobs] = React.useState<EnrichedJob[]>([]);
  const [skills, setSkills] = React.useState<Skill[]>([]);
  const [projects, setProjects] = React.useState<PortfolioProject[]>([]);
  const [cgpa, setCgpa] = React.useState<number | null>(null);
  const [loading, setLoading] = React.useState(true);

  const [jobModal, setJobModal] = React.useState(false);
  const [skillModal, setSkillModal] = React.useState(false);

  // JD Analyzer
  const [jdText, setJdText] = React.useState("");
  const [minCgpaCheck, setMinCgpaCheck] = React.useState("7.5");
  const [jdResult, setJdResult] = React.useState<EnrichedJob["analysis"] | null>(null);

  // Job form
  const [company, setCompany] = React.useState("");
  const [role, setRole] = React.useState("");
  const [location, setLocation] = React.useState("");
  const [jobDesc, setJobDesc] = React.useState("");

  // Skill form
  const [skillName, setSkillName] = React.useState("");
  const [proficiency, setProficiency] = React.useState<Skill["proficiency"]>("intermediate");

  const loadCareer = React.useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/career");
      const json = await res.json();
      if (json.ok) {
        setJobs(json.data.jobApplications || []);
        setSkills(json.data.skills || []);
        setProjects(json.data.portfolioProjects || []);
        setCgpa(json.data.currentCgpa ?? null);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void loadCareer();
  }, [loadCareer]);

  async function handleStageChange(id: string, stage: JobApplication["stage"]) {
    const res = await fetch("/api/career", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "update_stage", id, stage }),
    });
    if (res.ok) void loadCareer();
  }

  async function handleCreateJob(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/career", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        kind: "job",
        company,
        role,
        location,
        job_description: jobDesc,
      }),
    });
    if (res.ok) {
      toast.success("Application tracked");
      setJobModal(false);
      setCompany("");
      setRole("");
      void loadCareer();
    }
  }

  async function handleAddSkill(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/career", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "skill", name: skillName, proficiency }),
    });
    if (res.ok) {
      toast.success("Skill recorded");
      setSkillModal(false);
      setSkillName("");
      void loadCareer();
    }
  }

  async function handleAnalyzeJd() {
    if (!jdText.trim()) return;
    const res = await fetch("/api/career", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        kind: "analyze_jd",
        job_description: jdText,
        min_cgpa: minCgpaCheck ? Number(minCgpaCheck) : null,
      }),
    });
    const json = await res.json();
    if (json.ok) setJdResult(json.data.analysis);
  }

  if (loading) {
    return <Skeleton className="h-72" />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">CareerOS</h1>
          <p className="text-xs text-muted-foreground">
            Application pipeline, skills inventory, JD gap analyzer &amp; CGPA eligibility ({cgpa ? `CGPA ${cgpa.toFixed(2)}` : "No CGPA yet"})
          </p>
        </div>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" onClick={() => setSkillModal(true)}>
            <Plus className="h-3.5 w-3.5" /> Add Skill
          </Button>
          <Button size="sm" onClick={() => setJobModal(true)}>
            <Plus className="h-3.5 w-3.5" /> Track Application
          </Button>
        </div>
      </div>

      {/* Application Pipeline */}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {jobs.map((job) => (
          <Card key={job.id}>
            <CardHeader className="pb-2">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <CardTitle className="flex items-center gap-2">
                    <Briefcase className="h-4 w-4 text-indigo-500" />
                    {job.company}
                  </CardTitle>
                  <CardDescription>
                    {job.role} {job.location ? `• ${job.location}` : ""}
                  </CardDescription>
                </div>
                <Badge>{job.analysis.matchScorePct}% fit</Badge>
              </div>
            </CardHeader>
            <CardContent className="space-y-3 text-xs">
              <Select
                value={job.stage}
                onChange={(e) =>
                  void handleStageChange(job.id, e.target.value as JobApplication["stage"])
                }
                className="h-8 text-xs"
              >
                <option value="wishlist">Wishlist</option>
                <option value="applied">Applied</option>
                <option value="assessment">Assessment</option>
                <option value="interview">Interview</option>
                <option value="selected">Selected</option>
                <option value="rejected">Rejected</option>
              </Select>

              <div className="text-muted-foreground">{job.analysis.eligibilityNote}</div>

              {job.analysis.missingSkills.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  <span className="text-muted-foreground">Gaps:</span>
                  {job.analysis.missingSkills.map((s) => (
                    <Badge key={s} variant="warning">
                      {s}
                    </Badge>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        {/* JD Skill-Gap Analyzer */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-indigo-500" />
              Job Description Skill-Gap &amp; Eligibility Checker
            </CardTitle>
            <CardDescription>
              Paste a job description to compare requirements against your CareerOS skills &amp; AcademicOS CGPA
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <Textarea
              rows={4}
              value={jdText}
              onChange={(e) => setJdText(e.target.value)}
              placeholder="Paste job requirements (e.g. TypeScript, Next.js, PostgreSQL, Docker, Kubernetes, System Design)..."
            />
            <div className="flex items-center gap-2">
              <Input
                type="number"
                step="0.1"
                value={minCgpaCheck}
                onChange={(e) => setMinCgpaCheck(e.target.value)}
                className="w-32"
                placeholder="Min CGPA"
              />
              <Button type="button" onClick={() => void handleAnalyzeJd()}>
                Analyze Fit
              </Button>
            </div>
            {jdResult && (
              <div className="rounded-lg border border-border bg-muted/40 p-3 space-y-2 text-xs">
                <div className="font-semibold">Match Score: {jdResult.matchScorePct}%</div>
                <div className="flex items-center gap-1.5">
                  {jdResult.cgpaEligible === false ? (
                    <XCircle className="h-4 w-4 text-red-500" />
                  ) : (
                    <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                  )}
                  <span>{jdResult.eligibilityNote}</span>
                </div>
                <div>
                  <strong>Matched:</strong> {jdResult.matchedSkills.join(", ") || "None"}
                </div>
                <div>
                  <strong>Missing:</strong> {jdResult.missingSkills.join(", ") || "None"}
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Skills & Portfolio */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Code2 className="h-4 w-4 text-indigo-500" />
              Skills &amp; Portfolio Projects
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap gap-1.5">
              {skills.map((s) => (
                <Badge key={s.id} variant="secondary">
                  {s.name} ({s.proficiency})
                </Badge>
              ))}
            </div>
            <div className="space-y-2">
              {projects.map((p) => (
                <div key={p.id} className="rounded-lg border border-border p-3 text-xs space-y-1">
                  <div className="flex items-center justify-between font-semibold">
                    <span>{p.title}</span>
                    <Badge variant="outline">{p.status}</Badge>
                  </div>
                  <p className="text-muted-foreground">{p.summary}</p>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Modals */}
      <Dialog open={jobModal} onOpenChange={setJobModal}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Track Job / Internship Application</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleCreateJob} className="space-y-3">
            <Input
              placeholder="Company"
              value={company}
              onChange={(e) => setCompany(e.target.value)}
              required
            />
            <Input
              placeholder="Role (e.g. Software Engineer Intern)"
              value={role}
              onChange={(e) => setRole(e.target.value)}
              required
            />
            <Input
              placeholder="Location"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
            />
            <Textarea
              rows={3}
              placeholder="Paste job description for skill-gap analysis..."
              value={jobDesc}
              onChange={(e) => setJobDesc(e.target.value)}
            />
            <Button type="submit" className="w-full">
              Save Application
            </Button>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={skillModal} onOpenChange={setSkillModal}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Add Skill</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleAddSkill} className="space-y-3">
            <Input
              placeholder="Skill name (e.g. Kubernetes)"
              value={skillName}
              onChange={(e) => setSkillName(e.target.value)}
              required
            />
            <Select
              value={proficiency}
              onChange={(e) => setProficiency(e.target.value as Skill["proficiency"])}
            >
              <option value="beginner">Beginner</option>
              <option value="intermediate">Intermediate</option>
              <option value="advanced">Advanced</option>
              <option value="expert">Expert</option>
            </Select>
            <Button type="submit" className="w-full">
              Add Skill
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
