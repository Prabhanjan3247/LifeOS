"use client";

import * as React from "react";
import Link from "next/link";
import { Activity, Link2, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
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
  const [searchQuery, setSearchQuery] = React.useState("");
  const [moduleFilter, setModuleFilter] = React.useState("all");
  const [actorFilter, setActorFilter] = React.useState("all");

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

  const q = searchQuery.trim().toLowerCase();
  const filteredLinks = links.filter((link) => {
    if (moduleFilter !== "all" && link.source_type !== moduleFilter && link.target_type !== moduleFilter) {
      return false;
    }
    if (q) {
      return `${link.sourceLabel} ${link.targetLabel} ${link.relationship}`.toLowerCase().includes(q);
    }
    return true;
  });

  const filteredLogs = logs.filter((log) => {
    if (moduleFilter !== "all" && log.entity_type !== moduleFilter) return false;
    if (actorFilter !== "all" && log.actor !== actorFilter) return false;
    if (q) {
      return `${log.humanDescription} ${log.action} ${log.entity_type}`.toLowerCase().includes(q);
    }
    return true;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Activity &amp; Connected Records</h1>
          <p className="text-xs text-muted-foreground">
            Chronologically sorted cross-module connections and audit trail ({timezone})
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <div className="relative">
            <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search activity or links..."
              aria-label="Search timeline"
              className="h-8 pl-8 text-xs w-48"
            />
          </div>
          <Select
            aria-label="Filter by entity type"
            value={moduleFilter}
            onChange={(e) => setModuleFilter(e.target.value)}
            className="h-8 text-xs w-36"
          >
            <option value="all">All Records</option>
            <option value="transaction">Transactions</option>
            <option value="document">Documents</option>
            <option value="calendar_event">Calendar</option>
            <option value="ai_conversation">LifeAI Chats</option>
            <option value="skill">Career Skills</option>
          </Select>
          <Select
            aria-label="Filter by actor"
            value={actorFilter}
            onChange={(e) => setActorFilter(e.target.value)}
            className="h-8 text-xs w-32"
          >
            <option value="all">All Actors</option>
            <option value="user">User</option>
            <option value="ai_approved">AI Approved</option>
            <option value="worker">Worker</option>
          </Select>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Link2 className="h-4 w-4 text-primary" />
              Connected Records ({filteredLinks.length})
            </CardTitle>
            <CardDescription>Relationships across LifeOS modules</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {filteredLinks.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                No matching cross-module links.
              </p>
            ) : (
              filteredLinks.map((link) => (
                <div
                  key={link.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-border p-3 text-xs"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5 font-medium">
                      <Link
                        href={link.sourceHref || "/timeline"}
                        className="inline-flex items-center hover:underline text-primary"
                      >
                        <Badge variant="outline" className="mr-1">
                          {link.source_type}
                        </Badge>
                        {link.sourceLabel || link.source_id.slice(0, 8)}
                      </Link>
                      <span>→</span>
                      <Link
                        href={link.targetHref || "/timeline"}
                        className="inline-flex items-center hover:underline text-primary"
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
              Activity Timeline ({filteredLogs.length})
            </CardTitle>
            <CardDescription>Newest actions first</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 max-h-[60vh] overflow-y-auto">
            {filteredLogs.map((log) => (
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
