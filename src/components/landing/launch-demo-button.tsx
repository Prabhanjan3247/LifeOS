"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Loader2, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";

export function LaunchDemoButton({
  label = "Launch Interactive Demo",
  variant = "default",
}: {
  label?: string;
  variant?: "default" | "outline" | "secondary";
}) {
  const router = useRouter();
  const [loading, setLoading] = React.useState(false);

  async function handleLaunch() {
    setLoading(true);
    try {
      const res = await fetch("/api/auth/demo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reset: false }),
      });
      if (res.ok) {
        router.push("/dashboard");
        router.refresh();
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <Button size="lg" variant={variant} onClick={() => void handleLaunch()} disabled={loading}>
      {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
      {label}
    </Button>
  );
}
