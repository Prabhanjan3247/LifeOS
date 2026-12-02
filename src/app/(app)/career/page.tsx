"use client";

import * as React from "react";
import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { Briefcase, CheckCircle2, Code2, Pencil, Plus, Sparkles, XCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import type { JobApplication, PortfolioProject, Skill, VaultDocument } from "@/types/lifeos";

interface EnrichedJob extends JobApplication {
  analysis: {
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
  };
}

const STAGES: JobApplication["stage"][] = [
  "wishlist",
  "applied",
  "assessment",
  "interview",
  "selected",
  "rejected",
];

function CareerContent() {
  const searchParams = useSearchParams();
  const highlightedJobId = searchParams.get("jobId");

  const [jobs, setJobs] = React.useState<EnrichedJob[]>([]);
  const [skills, setSkills] = React.useState<Skill[]>([]);
  const [projects, setProjects] = React.useState<PortfolioProject[]>([]);
  const [resumes, setResumes] = React.useState<VaultDocument[]>([]);
  const [actualCgpa, setActualCgpa] = React.useState<number | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [viewMode, setViewMode] = React.useState<"kanban" | "cards">("kanban");

  const [jobModal, setJobModal] = React.useState(false);
  const [editingJob, setEditingJob] = React.useState<EnrichedJob | null>(null);
  const [skillModal, setSkillModal] = React.useState(false);
  const [projectModal, setProjectModal] = React.useState(false);

  // JD Analyzer
  const [jdText, setJdText] = React.useState("");
  const [minCgpaCheck, setMinCgpaCheck] = React.useState("");
  const [jdResult, setJdResult] = React.useState<EnrichedJob["analysis"] | null>(null);

  // Job form
  const [company, setCompany] = React.useState("");
  const [role, setRole] = React.useState("");
  const [location, setLocation] = React.useState("");
  const [jobUrl, setJobUrl] = React.useState("");
  const [recruiterName, setRecruiterName] = React.useState("");
  const [recruiterEmail, setRecruiterEmail] = React.useState("");
  const [followUpAt, setFollowUpAt] = React.useState("");
  const [resumeId, setResumeId] = React.useState("");
  const [jobDesc, setJobDesc] = React.useState("");
  const [jobNotes, setJobNotes] = React.useState("");

  // Skill form
  const [skillName, setSkillName] = React.useState("");
  const [proficiency, setProficiency] = React.useState<Skill["proficiency"]>("intermediate");

  // Portfolio project form
  const [projTitle, setProjTitle] = React.useState("");
  const [projSummary, setProjSummary] = React.useState("");
  const [projStack, setProjStack] = React.useState("");
  const [projRepo, setProjRepo] = React.useState("");

  const loadCareer = React.useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/career");
      const json = await res.json();
      if (json.ok) {
        setJobs(json.data.jobApplications || []);
        setSkills(json.data.skills || []);
        setProjects(json.data.portfolioProjects || []);
        setResumes(json.data.resumes || []);
        setActualCgpa(json.data.currentCgpa ?? null);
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

  function openNewJobModal() {
    setEditingJob(null);
    setCompany("");
    setRole("");
    setLocation("");
    setJobUrl("");
    setRecruiterName("");
    setRecruiterEmail("");
    setFollowUpAt("");
    setResumeId(resumes[0]?.id || "");
    setJobDesc("");
    setJobNotes("");
    setJobModal(true);
  }

  function openEditJobModal(job: EnrichedJob) {
    setEditingJob(job);
    setCompany(job.company);
    setRole(job.role);
    setLocation(job.location);
    setJobUrl(job.job_url);
    setRecruiterName(job.recruiter_name || "");
    setRecruiterEmail(job.recruiter_email || "");
    setFollowUpAt(job.follow_up_at ? job.follow_up_at.slice(0, 10) : "");
    setResumeId(job.resume_document_id || "");
    setJobDesc(job.job_description);
    setJobNotes(job.notes);
    setJobModal(true);
  }

  async function handleSaveJob(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/career", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(
        editingJob
          ? {
              kind: "update_job",
              id: editingJob.id,
              recruiter_name: recruiterName,
              recruiter_email: recruiterEmail,
              follow_up_at: followUpAt ? new Date(followUpAt).toISOString() : null,
              resume_document_id: resumeId || null,
              notes: jobNotes,
            }
          : {
              kind: "job",
              company,
              role,
              location,
              job_url: jobUrl,
              recruiter_name: recruiterName,
              recruiter_email: recruiterEmail,
              follow_up_at: followUpAt ? new Date(followUpAt).toISOString() : null,
              resume_document_id: resumeId || null,
              job_description: jobDesc,
            }
      ),
    });
    if (res.ok) {
      toast.success(editingJob ? "Application updated" : "Application tracked");
      setJobModal(false);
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

  async function handleDeleteSkill(id: string) {
    const res = await fetch("/api/career", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "update_skill", id, delete: true }),
    });
    if (res.ok) void loadCareer();
  }

  async function handleAddProject(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/career", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        kind: "project",
        title: projTitle,
        summary: projSummary,
        tech_stack: projStack.split(",").map((s) => s.trim()).filter(Boolean),
        repo_url: projRepo,
      }),
    });
    if (res.ok) {
      toast.success("Portfolio project added");
      setProjectModal(false);
      setProjTitle("");
      setProjSummary("");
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
        min_cgpa: minCgpaCheck.trim() ? Number(minCgpaCheck) : null,
      }),
    });
    const json = await res.json();
    if (json.ok) setJdResult(json.data.analysis);
  }

  if (loading) return <Skeleton className="h-72" />;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">CareerOS</h1>
          <p className="text-xs text-muted-foreground">
            Pipeline Kanban, resume versions &amp; JD eligibility using Actual CGPA (
            {actualCgpa !== null ? actualCgpa.toFixed(2) : "No completed CGPA yet"})
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() => setViewMode((v) => (v === "kanban" ? "cards" : "kanban"))}
          >
            View: {viewMode === "kanban" ? "Kanban Board" : "Detailed Cards"}
          </Button>
          <Button size="sm" variant="outline" onClick={() => setSkillModal(true)}>
            <Plus className="h-3.5 w-3.5" /> Add Skill
          </Button>
          <Button size="sm" onClick={openNewJobModal}>
            <Plus className="h-3.5 w-3.5" /> Track Application
          </Button>
        </div>
      </div>

      {/* Kanban Pipeline or Card Grid */}
      {viewMode === "kanban" ? (
        <div className="overflow-x-auto pb-2">
          <div className="grid min-w-[980px] grid-cols-6 gap-3">
            {STAGES.map((stage) => {
              const stageJobs = jobs.filter((j) => j.stage === stage);
              return (
                <Card key={stage}>
                <CardHeader className="p-3 pb-2">
                  <CardTitle className="flex items-center justify-between text-xs uppercase tracking-wider text-muted-foreground">
                    <span>{stage}</span>
                    <Badge variant="secondary">{stageJobs.length}</Badge>
                  </CardTitle>
                </CardHeader>
                <CardContent className="p-3 pt-1 space-y-2">
                  {stageJobs.length === 0 ? (
                    <p className="py-4 text-center text-[11px] text-muted-foreground">Empty</p>
                  ) : (
                    stageJobs.map((job) => (
                      <div
                        key={job.id}
                        className={`rounded-lg border p-2.5 text-xs space-y-2 ${
                          highlightedJobId === job.id ? "border-indigo-500 ring-1 ring-indigo-500" : "border-border"
                        }`}
                      >
                        <div className="flex items-start justify-between gap-1">
                          <div>
                            <div className="font-semibold">{job.company}</div>
                            <div className="text-[11px] text-muted-foreground">{job.role}</div>
                          </div>
                          <Button
                            size="icon"
                            variant="ghost"
                            aria-label={`Edit ${job.company}`}
                            onClick={() => openEditJobModal(job)}
                            className="h-6 w-6"
                          >
                            <Pencil className="h-3 w-3" />
                          </Button>
                        </div>
                        <div className="flex flex-wrap gap-1">
                          <Badge title="Mandatory skills matched against your CareerOS profile">
                            Mandatory Skills: {job.analysis.matchScorePct}%
                          </Badge>
                          {job.analysis.cgpaEligible !== null && (
                            <Badge variant={job.analysis.cgpaEligible ? "success" : "destructive"}>
                              {job.analysis.cgpaEligible ? "CGPA Eligible" : "Below CGPA Cutoff"}
                            </Badge>
                          )}
                          {job.resume_document_id && (
                            <a
                              href={`/vault?docId=${encodeURIComponent(job.resume_document_id)}`}
                              className="text-[10px] font-medium text-primary underline"
                            >
                              Resume
                            </a>
                          )}
                        </div>
                        <Select
                          aria-label={`Stage for ${job.company}`}
                          value={job.stage}
                          onChange={(e) =>
                            void handleStageChange(job.id, e.target.value as JobApplication["stage"])
                          }
                          className="h-7 text-[11px]"
                        >
                          {STAGES.map((s) => (
                            <option key={s} value={s}>
                              {s}
                            </option>
                          ))}
                        </Select>
                      </div>
                    ))
                  )}
                </CardContent>
              </Card>
            );
          })}
          </div>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {jobs.map((job) => (
            <Card key={job.id}>
              <CardHeader className="pb-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <CardTitle className="flex items-center gap-2">
                      <Briefcase className="h-4 w-4 text-primary" />
                      {job.company}
                    </CardTitle>
                    <CardDescription>
                      {job.role} {job.location ? `• ${job.location}` : ""}
                    </CardDescription>
                  </div>
                  <Badge>{job.analysis.matchScorePct}% mandatory skills</Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-3 text-xs">
                <div className="text-muted-foreground">{job.analysis.eligibilityNote}</div>
                {job.recruiter_name && (
                  <div className="text-muted-foreground">
                    Recruiter: {job.recruiter_name} {job.recruiter_email ? `(${job.recruiter_email})` : ""}
                  </div>
                )}
                {job.analysis.missingSkills.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    <span className="text-muted-foreground">Missing mandatory:</span>
                    {job.analysis.missingSkills.map((s) => (
                      <Badge key={s} variant="warning">
                        {s}
                      </Badge>
                    ))}
                  </div>
                )}
                {job.analysis.preferredMissingSkills.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    <span className="text-muted-foreground">Optional gaps:</span>
                    {job.analysis.preferredMissingSkills.map((s) => (
                      <Badge key={s} variant="outline">
                        {s}
                      </Badge>
                    ))}
                  </div>
                )}
                {job.job_url && (
                  <a
                    href={job.job_url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-block text-indigo-600 underline dark:text-indigo-400"
                  >
                    Open Posting
                  </a>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        {/* JD Skill-Gap Analyzer */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-indigo-500" />
              Job Description Skill-Gap &amp; Eligibility Checker
            </CardTitle>
            <CardDescription>
              Separates mandatory vs optional/preferred skills and extracts minimum CGPA automatically
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div>
              <label htmlFor="jd-analyzer-input" className="sr-only">Job description text</label>
              <Textarea
                id="jd-analyzer-input"
                rows={4}
                value={jdText}
                onChange={(e) => setJdText(e.target.value)}
                placeholder="Required: TypeScript, React, PostgreSQL, AWS. Minimum CGPA 8.0. Optional: Java, Kubernetes..."
              />
            </div>
            <div className="flex items-center gap-2">
              <Input
                aria-label="Override minimum CGPA (optional)"
                type="number"
                step="0.1"
                value={minCgpaCheck}
                onChange={(e) => setMinCgpaCheck(e.target.value)}
                className="w-44"
                placeholder="Min CGPA (auto from JD)"
              />
              <Button type="button" onClick={() => void handleAnalyzeJd()}>
                Analyze Fit
              </Button>
            </div>
            {jdResult && (
              <div className="rounded-lg border border-border bg-muted/40 p-3 space-y-2 text-xs">
                <div className="flex flex-wrap gap-2 font-semibold">
                  <span>Mandatory Match: {jdResult.matchScorePct}%</span>
                  {jdResult.preferredSkills.length > 0 && (
                    <span className="text-muted-foreground">
                      • Optional Match: {jdResult.preferredMatchScorePct}%
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  {jdResult.cgpaEligible === false ? (
                    <XCircle className="h-4 w-4 text-red-500" />
                  ) : (
                    <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                  )}
                  <span>{jdResult.eligibilityNote}</span>
                </div>
                <div>
                  <strong>Matched Required:</strong> {jdResult.matchedSkills.join(", ") || "None"}
                </div>
                <div>
                  <strong>Missing Required:</strong> {jdResult.missingSkills.join(", ") || "None"}
                </div>
                {jdResult.preferredSkills.length > 0 && (
                  <div>
                    <strong>Optional / Preferred:</strong>{" "}
                    {jdResult.preferredSkills.join(", ")}
                  </div>
                )}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Skills, Resumes & Portfolio */}
        <Card>
          <CardHeader className="flex-row items-center justify-between">
            <CardTitle className="flex items-center gap-2">
              <Code2 className="h-4 w-4 text-indigo-500" />
              Skills, Resumes &amp; Portfolio
            </CardTitle>
            <Button size="sm" variant="outline" onClick={() => setProjectModal(true)}>
              <Plus className="h-3.5 w-3.5" /> Add Project
            </Button>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap gap-1.5">
              {skills.map((s) => (
                <Badge key={s.id} variant="secondary" className="gap-1">
                  {s.name} ({s.proficiency})
                  <button
                    type="button"
                    aria-label={`Remove ${s.name}`}
                    onClick={() => void handleDeleteSkill(s.id)}
                    className="ml-1 text-muted-foreground hover:text-red-500"
                  >
                    ×
                  </button>
                </Badge>
              ))}
            </div>
            {resumes.length > 0 && (
              <div className="text-xs space-y-1">
                <div className="font-semibold text-muted-foreground">VaultOS Resume Versions</div>
                {resumes.map((r) => (
                  <div key={r.id} className="rounded border border-border px-2.5 py-1.5">
                    {r.title}
                  </div>
                ))}
              </div>
            )}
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

      {/* Add / Edit Job Modal */}
      <Dialog open={jobModal} onOpenChange={setJobModal}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{editingJob ? `Update ${editingJob.company}` : "Track Job Application"}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSaveJob} className="space-y-3">
            {!editingJob && (
              <>
                <Input placeholder="Company" value={company} onChange={(e) => setCompany(e.target.value)} required />
                <Input placeholder="Role" value={role} onChange={(e) => setRole(e.target.value)} required />
                <Input placeholder="Location" value={location} onChange={(e) => setLocation(e.target.value)} />
                <Input placeholder="Posting URL" value={jobUrl} onChange={(e) => setJobUrl(e.target.value)} />
              </>
            )}
            <div className="grid grid-cols-2 gap-2">
              <Input
                placeholder="Recruiter name"
                value={recruiterName}
                onChange={(e) => setRecruiterName(e.target.value)}
              />
              <Input
                placeholder="Recruiter email"
                value={recruiterEmail}
                onChange={(e) => setRecruiterEmail(e.target.value)}
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="job-followup" className="text-xs font-medium">Follow-up Date</label>
                <Input
                  id="job-followup"
                  type="date"
                  value={followUpAt}
                  onChange={(e) => setFollowUpAt(e.target.value)}
                />
              </div>
              <div>
                <label htmlFor="job-resume" className="text-xs font-medium">Resume Version</label>
                <Select id="job-resume" value={resumeId} onChange={(e) => setResumeId(e.target.value)}>
                  <option value="">None linked</option>
                  {resumes.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.title}
                    </option>
                  ))}
                </Select>
              </div>
            </div>
            {editingJob ? (
              <Textarea
                rows={3}
                placeholder="Interview notes..."
                value={jobNotes}
                onChange={(e) => setJobNotes(e.target.value)}
              />
            ) : (
              <Textarea
                rows={3}
                placeholder="Paste job description for skill-gap & CGPA analysis..."
                value={jobDesc}
                onChange={(e) => setJobDesc(e.target.value)}
              />
            )}
            <Button type="submit" className="w-full">
              {editingJob ? "Update Application" : "Save Application"}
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
              aria-label="Skill name"
              placeholder="Skill name (e.g. Kubernetes)"
              value={skillName}
              onChange={(e) => setSkillName(e.target.value)}
              required
            />
            <Select
              aria-label="Skill proficiency"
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

      <Dialog open={projectModal} onOpenChange={setProjectModal}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Add Portfolio Project</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleAddProject} className="space-y-3">
            <Input
              placeholder="Project title"
              value={projTitle}
              onChange={(e) => setProjTitle(e.target.value)}
              required
            />
            <Textarea
              rows={2}
              placeholder="Summary"
              value={projSummary}
              onChange={(e) => setProjSummary(e.target.value)}
            />
            <Input
              placeholder="Tech stack (comma-separated)"
              value={projStack}
              onChange={(e) => setProjStack(e.target.value)}
            />
            <Input
              placeholder="GitHub repo URL"
              value={projRepo}
              onChange={(e) => setProjRepo(e.target.value)}
            />
            <Button type="submit" className="w-full">
              Save Project
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default function CareerPage() {
  return (
    <Suspense fallback={<Skeleton className="h-72" />}>
      <CareerContent />
    </Suspense>
  );
}
