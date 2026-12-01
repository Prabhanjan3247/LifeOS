"use client";

import * as React from "react";
import { Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import {
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Mail,
  Sparkles,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { LifeOsLogo } from "@/components/ui/logo";
import { sanitizeRedirectPath } from "@/lib/security/redirect";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/config";

type AuthMode = "signin" | "signup" | "reset" | "update-password";

function getPasswordStrength(pw: string): {
  score: number;
  label: string;
  colorClass: string;
} {
  if (!pw) return { score: 0, label: "", colorClass: "bg-muted" };
  let score = 0;
  if (pw.length >= 8) score += 1;
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) score += 1;
  if (/\d/.test(pw)) score += 1;
  if (/[^A-Za-z0-9]/.test(pw) || pw.length >= 12) score += 1;

  if (score <= 1) return { score: 1, label: "Weak — use 8+ characters", colorClass: "bg-red-500" };
  if (score === 2) return { score: 2, label: "Fair — add numbers or symbols", colorClass: "bg-amber-500" };
  if (score === 3) return { score: 3, label: "Good", colorClass: "bg-emerald-500" };
  return { score: 4, label: "Strong", colorClass: "bg-emerald-600" };
}

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const supabaseReady = isSupabaseConfigured();

  const initialModeParam = searchParams.get("mode");
  const returnTo = sanitizeRedirectPath(searchParams.get("returnTo"), "/dashboard");

  const [mode, setMode] = React.useState<AuthMode>(
    initialModeParam === "signup"
      ? "signup"
      : initialModeParam === "reset"
        ? "reset"
        : initialModeParam === "update-password"
          ? "update-password"
          : "signin"
  );
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [showPassword, setShowPassword] = React.useState(false);
  const [fullName, setFullName] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const [resending, setResending] = React.useState(false);
  const [verificationPendingEmail, setVerificationPendingEmail] = React.useState<string | null>(null);
  const [formError, setFormError] = React.useState<string | null>(null);

  const switchMode = React.useCallback(
    (nextMode: AuthMode) => {
      setMode(nextMode);
      setFormError(null);
      const params = new URLSearchParams(searchParams.toString());
      if (nextMode === "signin") {
        params.delete("mode");
      } else {
        params.set("mode", nextMode);
      }
      params.delete("error");
      params.delete("message");
      const qs = params.toString();
      router.replace(qs ? `/login?${qs}` : "/login", { scroll: false });
    },
    [router, searchParams]
  );

  const handleDemoEnter = React.useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/auth/demo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reset: false }),
      });
      if (res.ok) {
        toast.success("Entered Demo Workspace");
        router.push(returnTo);
        router.refresh();
      }
    } finally {
      setLoading(false);
    }
  }, [router, returnTo]);

  React.useEffect(() => {
    const m = searchParams.get("mode");
    const err = searchParams.get("error");
    const msg = searchParams.get("message");
    if (err) {
      const safeMsg =
        msg && /expired|invalid/i.test(msg)
          ? "This verification or reset link has expired or is invalid. Please request a fresh link below."
          : msg || "Authentication could not be completed. Please try again.";
      setFormError(safeMsg);
      toast.error(safeMsg);
    }
    if (m === "demo") {
      void handleDemoEnter();
    } else if (m === "signup" || m === "reset" || m === "update-password") {
      setMode(m);
    } else {
      setMode("signin");
    }
  }, [searchParams, handleDemoEnter]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (loading) return;
    setFormError(null);

    if (!supabaseReady) {
      setFormError("Cloud sign-in is not configured in this environment. Explore the Interactive Demo below.");
      return;
    }

    if (mode !== "reset" && password.length < 8) {
      setFormError("Password must be at least 8 characters long.");
      return;
    }

    setLoading(true);
    try {
      const sb = createSupabaseBrowserClient();
      if (mode === "signin") {
        const { error } = await sb.auth.signInWithPassword({ email: email.trim(), password });
        if (error) {
          if (/email not confirmed/i.test(error.message)) {
            setVerificationPendingEmail(email.trim());
            setFormError("Please confirm your email address before signing in, or resend your verification email.");
            return;
          }
          setFormError("Invalid email or password. Please check your credentials and try again.");
          return;
        }
        toast.success("Welcome back!");
        router.push(returnTo);
        router.refresh();
      } else if (mode === "signup") {
        const { data, error } = await sb.auth.signUp({
          email: email.trim(),
          password,
          options: {
            data: { full_name: fullName.trim() || "LifeOS User" },
            emailRedirectTo: `${window.location.origin}/api/auth/callback?next=${encodeURIComponent(
              returnTo !== "/dashboard" ? returnTo : "/onboarding"
            )}`,
          },
        });
        if (error) {
          // Do not leak detailed account existence info on existing email registration
          setFormError(
            "Unable to complete registration. If you already have an account with this email, try signing in or resetting your password."
          );
          return;
        }
        if (data.user && !data.session) {
          setVerificationPendingEmail(email.trim());
          toast.success("Verification email sent! Please check your inbox to activate your account.");
        } else {
          toast.success("Account created! Personalizing your workspace.");
          router.push(returnTo !== "/dashboard" ? returnTo : "/onboarding");
          router.refresh();
        }
      } else if (mode === "reset") {
        const { error } = await sb.auth.resetPasswordForEmail(email.trim(), {
          redirectTo: `${window.location.origin}/api/auth/callback?next=/login?mode=update-password&type=recovery`,
        });
        if (error) {
          setFormError("Could not send password reset email right now. Please try again shortly.");
          return;
        }
        toast.success("If an account exists for that email, a reset link has been sent.");
        switchMode("signin");
      } else if (mode === "update-password") {
        const { error } = await sb.auth.updateUser({ password });
        if (error) {
          setFormError("Password update link may have expired. Request a new reset link.");
          return;
        }
        toast.success("Password updated! Signing you in.");
        router.push(returnTo);
        router.refresh();
      }
    } catch {
      setFormError("Authentication request failed. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  async function handleResendVerification() {
    if (!verificationPendingEmail || !supabaseReady || resending) return;
    setResending(true);
    try {
      const sb = createSupabaseBrowserClient();
      const { error } = await sb.auth.resend({
        type: "signup",
        email: verificationPendingEmail,
        options: {
          emailRedirectTo: `${window.location.origin}/api/auth/callback?next=${encodeURIComponent(returnTo)}`,
        },
      });
      if (error) {
        toast.error("Could not resend verification email right now.");
      } else {
        toast.success(`Verification email resent to ${verificationPendingEmail}`);
      }
    } finally {
      setResending(false);
    }
  }

  async function handleGoogleLogin() {
    if (!supabaseReady || loading) {
      toast.error("Google sign-in requires cloud authentication configuration.");
      return;
    }
    setLoading(true);
    try {
      const sb = createSupabaseBrowserClient();
      const { error } = await sb.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: `${window.location.origin}/api/auth/callback?next=${encodeURIComponent(returnTo)}`,
        },
      });
      if (error) {
        toast.error(error.message);
        setLoading(false);
      }
    } catch {
      setLoading(false);
    }
  }

  const strength = mode === "signup" || mode === "update-password" ? getPasswordStrength(password) : null;

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-background p-4">
      <div className="w-full max-w-md space-y-5">
        <div className="flex items-center justify-between">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back to Home
          </Link>
          {returnTo !== "/dashboard" && (
            <span className="text-[11px] text-muted-foreground">
              Destination saved
            </span>
          )}
        </div>

        <div className="text-center space-y-2">
          <div className="flex justify-center">
            <LifeOsLogo className="h-11 w-11" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight">Welcome to LifeOS</h1>
          <p className="text-sm text-muted-foreground">
            Everything that matters, in one place.
          </p>
        </div>

        <Card className="rounded-2xl shadow-sm">
          <CardHeader className="pb-4">
            <CardTitle className="text-lg">
              {mode === "signin"
                ? "Sign in"
                : mode === "signup"
                  ? "Create account"
                  : mode === "reset"
                    ? "Reset password"
                    : "Set new password"}
            </CardTitle>
            <CardDescription>
              {mode === "signin"
                ? "Continue to your personal LifeOS workspace."
                : mode === "signup"
                  ? "Start organizing finances, academics, schedule & notes."
                  : mode === "reset"
                    ? "Enter your email to receive a secure password reset link."
                    : "Choose a strong new password for your account."}
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-4">
            {supabaseReady && (mode === "signin" || mode === "signup") && (
              <>
                <Button
                  type="button"
                  variant="outline"
                  className="w-full font-medium"
                  disabled={loading}
                  onClick={() => void handleGoogleLogin()}
                >
                  <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="#4285F4"
                      d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                    />
                  </svg>
                  Continue with Google
                </Button>
                <div className="relative flex py-1 items-center">
                  <div className="grow border-t border-border" />
                  <span className="shrink mx-3 text-[11px] uppercase tracking-wider text-muted-foreground">
                    or continue with email
                  </span>
                  <div className="grow border-t border-border" />
                </div>
              </>
            )}

            {formError && (
              <div
                role="alert"
                className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive"
              >
                {formError}
              </div>
            )}

            {verificationPendingEmail && (
              <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs space-y-2">
                <div className="flex items-start gap-2 font-medium text-emerald-700 dark:text-emerald-300">
                  <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>Check {verificationPendingEmail} for your confirmation link.</span>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={resending}
                  onClick={() => void handleResendVerification()}
                >
                  {resending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Mail className="h-3.5 w-3.5" />}
                  Resend verification email
                </Button>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-3.5">
              {mode === "signup" && (
                <div className="space-y-1">
                  <label htmlFor="auth-fullname" className="text-xs font-medium">
                    Full name
                  </label>
                  <Input
                    id="auth-fullname"
                    autoComplete="name"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Aarav Sharma"
                    required
                  />
                </div>
              )}

              {mode !== "update-password" && (
                <div className="space-y-1">
                  <label htmlFor="auth-email" className="text-xs font-medium">
                    Email address
                  </label>
                  <Input
                    id="auth-email"
                    type="email"
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    required
                  />
                </div>
              )}

              {mode !== "reset" && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label htmlFor="auth-password" className="text-xs font-medium">
                      Password
                    </label>
                    {mode === "signin" && (
                      <button
                        type="button"
                        onClick={() => switchMode("reset")}
                        className="text-xs text-primary hover:underline"
                      >
                        Forgot password?
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <Input
                      id="auth-password"
                      type={showPassword ? "text" : "password"}
                      autoComplete={mode === "signin" ? "current-password" : "new-password"}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Minimum 8 characters"
                      minLength={8}
                      required
                      className="pr-10"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? "Hide password" : "Show password"}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:text-foreground"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>

                  {strength && password.length > 0 && (
                    <div className="space-y-1 pt-0.5">
                      <div className="grid grid-cols-4 gap-1">
                        {[1, 2, 3, 4].map((step) => (
                          <div
                            key={step}
                            className={`h-1 rounded-full ${
                              strength.score >= step ? strength.colorClass : "bg-muted"
                            }`}
                          />
                        ))}
                      </div>
                      <p className="text-[11px] text-muted-foreground">{strength.label}</p>
                    </div>
                  )}
                </div>
              )}

              {mode === "signup" && (
                <p className="text-[11px] leading-relaxed text-muted-foreground">
                  By creating an account, you agree to our{" "}
                  <Link href="/terms" className="underline hover:text-foreground">
                    Terms of Service
                  </Link>{" "}
                  and{" "}
                  <Link href="/privacy" className="underline hover:text-foreground">
                    Privacy Policy
                  </Link>
                  .
                </p>
              )}

              <Button type="submit" className="w-full" disabled={loading || !supabaseReady}>
                {loading && <Loader2 className="h-4 w-4 animate-spin" />}
                {mode === "signin"
                  ? "Sign in"
                  : mode === "signup"
                    ? "Create account"
                    : mode === "reset"
                      ? "Send reset link"
                      : "Update password"}
              </Button>
            </form>

            <div className="flex items-center justify-center text-xs text-muted-foreground pt-1">
              {mode === "signin" ? (
                <span>
                  New to LifeOS?{" "}
                  <button
                    type="button"
                    onClick={() => switchMode("signup")}
                    className="font-medium text-primary hover:underline"
                  >
                    Create an account
                  </button>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => switchMode("signin")}
                  className="font-medium text-primary hover:underline"
                >
                  Back to sign in
                </button>
              )}
            </div>

            <div className="relative flex py-1 items-center">
              <div className="grow border-t border-border" />
              <span className="shrink mx-3 text-[11px] uppercase tracking-wider text-muted-foreground">
                or try sandbox
              </span>
              <div className="grow border-t border-border" />
            </div>

            <Button
              type="button"
              variant="secondary"
              className="w-full"
              onClick={() => void handleDemoEnter()}
              disabled={loading}
            >
              <Sparkles className="h-4 w-4 text-primary" />
              Explore Interactive Demo
            </Button>
          </CardContent>
        </Card>

        <div className="flex flex-wrap items-center justify-center gap-3 text-xs text-muted-foreground">
          <Link href="/privacy" className="hover:text-foreground hover:underline">
            Privacy Policy
          </Link>
          <span>·</span>
          <Link href="/terms" className="hover:text-foreground hover:underline">
            Terms of Service
          </Link>
          <span>·</span>
          <Link href="/" className="hover:text-foreground hover:underline">
            Back to Home
          </Link>
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center text-sm text-muted-foreground">
          Loading authentication...
        </div>
      }
    >
      <LoginForm />
    </Suspense>
  );
}
