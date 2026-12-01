/**
 * Validates post-authentication redirect paths to prevent open redirects.
 * Only permits same-origin relative paths starting with a single '/'.
 */
export function sanitizeRedirectPath(
  candidate: string | null | undefined,
  fallback: string = "/dashboard"
): string {
  if (!candidate) return fallback;
  const trimmed = candidate.trim();
  if (!trimmed.startsWith("/")) return fallback;
  if (trimmed.startsWith("//") || trimmed.startsWith("/\\") || trimmed.includes("\\")) {
    return fallback;
  }
  if (/^\/(login|api\/auth)\b/i.test(trimmed)) {
    return fallback;
  }
  return trimmed;
}
