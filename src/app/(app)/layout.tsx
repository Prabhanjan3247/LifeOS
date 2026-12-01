import { redirect } from "next/navigation";
import { AppShell } from "@/components/shell/app-shell";
import { getOptionalAuthContext } from "@/lib/auth/session";
import { getProfile } from "@/lib/data/repository";

export default async function AuthenticatedAppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const ctx = await getOptionalAuthContext();
  if (!ctx) {
    redirect("/login");
  }

  const profile = await getProfile(ctx);

  return (
    <AppShell profile={profile} isDemo={ctx.isDemo}>
      {children}
    </AppShell>
  );
}
