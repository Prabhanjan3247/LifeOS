import { connectorFetchJson, ConnectorHttpError } from "@/lib/connectors/http";

export interface GitHubRepoItem {
  id: number;
  name: string;
  full_name: string;
  description: string | null;
  language: string | null;
  stargazers_count: number;
  html_url: string;
  updated_at: string;
  private: boolean;
}

export interface GitHubIssueItem {
  id: number;
  number: number;
  title: string;
  state: "open" | "closed";
  html_url: string;
  updated_at: string;
  pull_request?: unknown;
  milestone?: {
    title?: string;
    due_on?: string | null;
  } | null;
}

function githubHeaders(accessToken: string): Record<string, string> {
  return {
    Authorization: `Bearer ${accessToken}`,
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
  };
}

export async function listGitHubRepositories(
  accessToken: string,
  maxResults: number = 25
): Promise<{
  repos: GitHubRepoItem[];
  rateLimitRemaining?: number;
}> {
  const { data, headers } = await connectorFetchJson<GitHubRepoItem[]>(
    `https://api.github.com/user/repos?sort=updated&per_page=${Math.min(maxResults, 50)}`,
    { headers: githubHeaders(accessToken) }
  );
  const remHeader = headers.get("x-ratelimit-remaining");
  return {
    repos: Array.isArray(data) ? data : [],
    rateLimitRemaining:
      remHeader !== null && /^\d+$/.test(remHeader) ? Number(remHeader) : undefined,
  };
}

export async function getGitHubRepositoryReadme(
  accessToken: string,
  fullName: string
): Promise<string> {
  try {
    const { data } = await connectorFetchJson<{
      content?: string;
      encoding?: string;
    }>(`https://api.github.com/repos/${fullName}/readme`, {
      headers: githubHeaders(accessToken),
    });
    if (data.content && data.encoding === "base64") {
      return Buffer.from(data.content, "base64")
        .toString("utf8")
        .slice(0, 24_000);
    }
    return "";
  } catch (err) {
    if (err instanceof ConnectorHttpError && err.status === 404) {
      return "";
    }
    throw err;
  }
}

export async function listGitHubRepositoryIssues(
  accessToken: string,
  fullName: string,
  options?: { state?: "open" | "closed" | "all"; maxResults?: number }
): Promise<GitHubIssueItem[]> {
  const state = options?.state ?? "open";
  const max = Math.min(options?.maxResults ?? 20, 50);
  const { data } = await connectorFetchJson<GitHubIssueItem[]>(
    `https://api.github.com/repos/${fullName}/issues?state=${state}&per_page=${max}`,
    { headers: githubHeaders(accessToken) }
  );
  // GitHub issues endpoint also returns PRs; keep actual issues here
  return (Array.isArray(data) ? data : []).filter((item) => !item.pull_request);
}
