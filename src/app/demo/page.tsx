"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { LifeOsLogo } from "@/components/ui/logo";

export default function DemoEntryPage() {
  const router = useRouter();
  const [error, setError] = React.useState<string | null>(null);

  const launchDemo = React.useCallback(async () => {
    setError(null);
    try {
      const res = await fetch("/api/auth/demo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reset: false }),
      });
      if (!res.ok) {
        setError("Could not initialize the interactive demo session. Please try again.");
        return;
      }
      router.replace("/dashboard");
      router.refresh();
    } catch {
      setError("Network error while starting the demo session.");
    }
  }, [router]);

  React.useEffect(() => {
    void launchDemo();
  }, [launchDemo]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-4">
      <Card className="w-full max-w-md text-center">
        <CardHeader className="items-center space-y-2">
          <LifeOsLogo className="h-10 w-10" />
          <CardTitle className="flex items-center gap-2 text-lg">
            <Sparkles className="h-4 w-4 text-indigo-500" />
            Launching Interactive Demo
          </CardTitle>
          <CardDescription>
            Preparing an isolated sandbox workspace with sample student &amp; finance records.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {!error ? (
            <div className="flex items-center justify-center gap-2 py-2 text-xs text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin text-indigo-500" />
              Loading Demo Mode...
            </div>
          ) : (
            <div className="space-y-3">
              <p className="text-xs text-rose-600 dark:text-rose-400">{error}</p>
              <Button onClick={() => void launchDemo()} className="w-full">
                Retry Demo Launch
              </Button>
            </div>
          )}
          <div className="text-xs text-muted-foreground">
            Want your own private workspace?{" "}
            <Link href="/login?mode=signup" className="text-indigo-600 underline dark:text-indigo-400">
              Create Free Account
            </Link>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
