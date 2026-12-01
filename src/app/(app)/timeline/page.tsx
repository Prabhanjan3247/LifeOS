"use client";

import * as React from "react";
import { Activity, Link2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDateTimeInTz, formatRelativeDate } from "@/lib/utils";
import type { AuditLogItem, EntityLink } from "@/types/lifeos";

export default function TimelinePage() {
  const [timezone, setTimezone] = React.useState("Asia/Kolkata");
  const [locale, setLocale] = React.useState("en-IN");
  const [links, setLinks] = React.useState<EntityLink[]>([]);
  const [logs, setLogs] = React.useState<Array<AuditLogItem & { humanDescription?: string }>>([]);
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
                  className="flex items-center justify-between rounded-lg border border-border p-3 text-xs"
                >
                  <div className="space-y-0.5">
                    <div className="font-medium">
                      <Badge variant="outline" className="mr-1.5">
                        {link.source_type}
                      </Badge>
                      →
                      <Badge variant="secondary" className="ml-1.5">
                        {link.target_type}
                      </Badge>
                    </div>
                    <div className="text-muted-foreground text-[11px] capitalize">
                      {link.relationship.replace(/_/g, " ")}
                    </div>
                  </div>
                  <span className="text-[11px] text-muted-foreground">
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
              <div
                key={log.id}
                className="flex items-center justify-between rounded-lg border border-border p-3 text-xs"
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
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
