"use client";

import * as React from "react";
import Link from "next/link";
import { Activity, Link2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDateTimeInTz, formatRelativeDate } from "@/lib/utils";
import type { AuditLogItem, EntityLink } from "@/types/lifeos";

interface EnrichedLink extends EntityLink {
  sourceLabel?: string;
  sourceHref?: string;
  targetLabel?: string;
  targetHref?: string;
}

export default function TimelinePage() {
  const [timezone, setTimezone] = React.useState("Asia/Kolkata");
  const [locale, setLocale] = React.useState("en-IN");
  const [links, setLinks] = React.useState<EnrichedLink[]>([]);
  const [logs, setLogs] = React.useState<Array<AuditLogItem & { humanDescription?: string; href?: string }>>([]);
  const [loading, setLoading] = React.useState(true);

  React.useEffect(() => {
    fetch("/api/timeline")
      .then((r) => r.json())
      .then((json) => {
        if (json.ok) {
          setTimezone(json.data.timezone || "Asia/Kolkata");
          setLocale(json.data.locale || "en-IN");
          setLinks(json.data.entityLinks || []);
          setLogs(json.data.auditLogs || []);
        }
      })
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <Skeleton className="h-72" />;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Cross-Module Intelligence &amp; Timeline</h1>
        <p className="text-xs text-muted-foreground">
          Connected records and activity history shown in your configured timezone ({timezone})
        </p>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Link2 className="h-4 w-4 text-indigo-500" />
              Connected Records ({links.length})
            </CardTitle>
            <CardDescription>Relationships across LifeOS modules</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {links.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                No cross-module links yet. Approve a Smart Capture bundle to connect records automatically.
              </p>
            ) : (
              links.map((link) => (
                <div
                  key={link.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-border p-3 text-xs"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5 font-medium">
                      <Link
                        href={link.sourceHref || "/timeline"}
                        className="inline-flex items-center hover:underline text-indigo-600 dark:text-indigo-400"
                      >
                        <Badge variant="outline" className="mr-1">
                          {link.source_type}
                        </Badge>
                        {link.sourceLabel || link.source_id.slice(0, 8)}
                      </Link>
                      <span>→</span>
                      <Link
                        href={link.targetHref || "/timeline"}
                        className="inline-flex items-center hover:underline text-indigo-600 dark:text-indigo-400"
                      >
                        <Badge variant="secondary" className="mr-1">
                          {link.target_type}
                        </Badge>
                        {link.targetLabel || link.target_id.slice(0, 8)}
                      </Link>
                    </div>
                    <div className="text-muted-foreground text-[11px] capitalize">
                      {link.relationship.replace(/_/g, " ")}
                    </div>
                  </div>
                  <span className="text-[11px] text-muted-foreground shrink-0">
                    {formatRelativeDate(link.created_at, timezone, locale)}
                  </span>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-emerald-500" />
              Activity Timeline ({logs.length})
            </CardTitle>
            <CardDescription>Sanitized log of user, worker, and AI-approved actions</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 max-h-[60vh] overflow-y-auto">
            {logs.map((log) => (
              <Link
                key={log.id}
                href={log.href || "/timeline"}
                className="flex items-center justify-between gap-2 rounded-lg border border-border p-3 text-xs hover:bg-muted/50 transition-colors"
              >
                <div>
                  <div className="font-medium">{log.humanDescription || log.action}</div>
                  <div className="text-muted-foreground">
                    {log.entity_type} • {formatDateTimeInTz(log.created_at, timezone, locale)}
                  </div>
                </div>
                <Badge variant={log.actor === "ai_approved" ? "default" : "secondary"}>
                  {log.actor}
                </Badge>
              </Link>
            ))}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
