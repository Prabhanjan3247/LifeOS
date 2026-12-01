import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/shell/app-shell";
import { getOptionalAuthContext } from "@/lib/auth/session";
import { getProfile } from "@/lib/data/repository";
import { sanitizeRedirectPath } from "@/lib/security/redirect";

export default async function AuthenticatedAppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const ctx = await getOptionalAuthContext();
  if (!ctx) {
    const hdrs = await headers();
    const currentPath = hdrs.get("x-current-path");
    const safeReturn = sanitizeRedirectPath(currentPath, "/dashboard");
    const query =
      safeReturn && safeReturn !== "/dashboard"
        ? `?returnTo=${encodeURIComponent(safeReturn)}`
        : "";
    redirect(`/login${query}`);
  }

  const profile = await getProfile(ctx);

  return (
    <AppShell profile={profile} isDemo={ctx.isDemo}>
      {children}
    </AppShell>
  );
}
