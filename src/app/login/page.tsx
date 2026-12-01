"use client";

import * as React from "react";
import { Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { KeyRound, Loader2, Shield, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { LifeOsLogo } from "@/components/ui/logo";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/config";

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const supabaseReady = isSupabaseConfigured();

  const initialModeParam = searchParams.get("mode");
  const [mode, setMode] = React.useState<"signin" | "signup" | "reset">(
    initialModeParam === "signup"
      ? "signup"
      : initialModeParam === "reset"
        ? "reset"
        : "signin"
  );
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [fullName, setFullName] = React.useState("");
  const [loading, setLoading] = React.useState(false);

  const handleDemoEnter = React.useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/auth/demo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reset: false }),
      });
      if (res.ok) {
        toast.success("Entered Demo Workspace (Sample Data)");
        router.push("/dashboard");
        router.refresh();
      }
    } finally {
      setLoading(false);
    }
  }, [router]);

  React.useEffect(() => {
    const m = searchParams.get("mode");
    const err = searchParams.get("error");
    const msg = searchParams.get("message");
    if (err) {
      toast.error(msg || "Authentication callback failed. Please check your provider settings and try again.");
    }
    if (m === "demo") {
      void handleDemoEnter();
    } else if (m === "signup" || m === "reset" || m === "signin") {
      setMode(m);
    }
  }, [searchParams, handleDemoEnter]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!supabaseReady) {
      toast.error("Supabase environment variables are not configured. Use Demo Workspace or configure .env.local.");
      return;
    }

    setLoading(true);
    try {
      const sb = createSupabaseBrowserClient();
      if (mode === "signin") {
        const { error } = await sb.auth.signInWithPassword({ email, password });
        if (error) throw error;
        toast.success("Signed in!");
        router.push("/dashboard");
        router.refresh();
      } else if (mode === "signup") {
        const { error } = await sb.auth.signUp({
          email,
          password,
          options: {
            data: { full_name: fullName },
            emailRedirectTo: `${window.location.origin}/api/auth/callback?next=/onboarding`,
          },
        });
        if (error) throw error;
        toast.success("Account created! Check your email or proceed to onboarding.");
        router.push("/onboarding");
        router.refresh();
      } else {
        const { error } = await sb.auth.resetPasswordForEmail(email, {
          redirectTo: `${window.location.origin}/api/auth/callback?next=/settings`,
        });
        if (error) throw error;
        toast.success("Password reset email sent if that account exists.");
        setMode("signin");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Authentication failed.");
    } finally {
      setLoading(false);
    }
  }

  async function handleGoogleLogin() {
    if (!supabaseReady) {
      toast.error("Configure Supabase + Google OAuth first.");
      return;
    }
    const sb = createSupabaseBrowserClient();
    const { error } = await sb.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: `${window.location.origin}/api/auth/callback?next=/dashboard`,
      },
    });
    if (error) toast.error(error.message);
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-4">
      <div className="w-full max-w-md space-y-4">
        <div className="text-center space-y-2">
          <div className="flex justify-center">
            <LifeOsLogo className="h-11 w-11" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight">Welcome to LifeOS</h1>
          <p className="text-xs text-muted-foreground">
            Your private, tenant-isolated personal operating system
          </p>
        </div>

        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle>
                {mode === "signin"
                  ? "Sign in"
                  : mode === "signup"
                    ? "Create account"
                    : "Reset password"}
              </CardTitle>
              <Badge variant={supabaseReady ? "success" : "secondary"}>
                {supabaseReady ? "Supabase Connected" : "Local Mode"}
              </Badge>
            </div>
            <CardDescription>
              {supabaseReady
                ? "Authenticate securely via Supabase Auth."
                : "Configure NEXT_PUBLIC_SUPABASE_URL & ANON_KEY for persistent cloud auth, or explore Demo Mode below."}
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-4">
            <form onSubmit={handleSubmit} className="space-y-3">
              {mode === "signup" && (
                <div className="space-y-1">
                  <label htmlFor="auth-fullname" className="text-xs font-medium">
                    Full Name
                  </label>
                  <Input
                    id="auth-fullname"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Aarav Sharma"
                    required
                  />
                </div>
              )}

              <div className="space-y-1">
                <label htmlFor="auth-email" className="text-xs font-medium">
                  Email
                </label>
                <Input
                  id="auth-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  required
                />
              </div>

              {mode !== "reset" && (
                <div className="space-y-1">
                  <label htmlFor="auth-password" className="text-xs font-medium">
                    Password
                  </label>
                  <Input
                    id="auth-password"
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Minimum 8 characters"
                    minLength={6}
                    required
                  />
                </div>
              )}

              <Button type="submit" className="w-full" disabled={loading || !supabaseReady}>
                {loading && <Loader2 className="h-4 w-4 animate-spin" />}
                {mode === "signin"
                  ? "Sign in"
                  : mode === "signup"
                    ? "Create Account"
                    : "Send Reset Link"}
              </Button>
            </form>

            {supabaseReady && mode !== "reset" && (
              <Button
                type="button"
                variant="outline"
                className="w-full"
                onClick={() => void handleGoogleLogin()}
              >
                <KeyRound className="h-4 w-4" />
                Continue with Google
              </Button>
            )}

            <div className="flex items-center justify-between text-xs text-muted-foreground">
              {mode === "signin" ? (
                <>
                  <button
                    type="button"
                    onClick={() => setMode("signup")}
                    className="hover:text-foreground underline"
                  >
                    Create an account
                  </button>
                  <button
                    type="button"
                    onClick={() => setMode("reset")}
                    className="hover:text-foreground underline"
                  >
                    Forgot password?
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => setMode("signin")}
                  className="hover:text-foreground underline"
                >
                  Back to sign in
                </button>
              )}
            </div>

            <div className="relative py-1">
              <div className="absolute inset-0 flex items-center">
                <span className="w-full border-t border-border" />
              </div>
              <div className="relative flex justify-center text-[11px] uppercase">
                <span className="bg-card px-2 text-muted-foreground">Demonstration Sandbox</span>
              </div>
            </div>

            <Button
              type="button"
              variant="secondary"
              className="w-full"
              disabled={loading}
              onClick={() => void handleDemoEnter()}
            >
              <Sparkles className="h-4 w-4 text-indigo-500" />
              Explore Interactive Demo (Sample Data)
            </Button>

            <p className="flex items-center justify-center gap-1.5 text-[11px] text-muted-foreground">
              <Shield className="h-3.5 w-3.5 text-emerald-500" />
              Demo data is clearly badged and isolated from real user accounts.
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="flex min-h-screen items-center justify-center text-sm">Loading...</div>}>
      <LoginForm />
    </Suspense>
  );
}
