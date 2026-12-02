import { connectorFetchJson, ConnectorHttpError } from "@/lib/connectors/http";

export interface GoogleCalendarListItem {
  id: string;
  summary: string;
  primary?: boolean;
  accessRole?: string;
}

export interface GoogleCalendarEventItem {
  id: string;
  status?: string;
  summary?: string;
  description?: string;
  location?: string;
  updated?: string;
  start?: { dateTime?: string; date?: string; timeZone?: string };
  end?: { dateTime?: string; date?: string; timeZone?: string };
}

export interface GoogleDriveFileItem {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime?: string;
  webViewLink?: string;
  size?: string;
}

export interface GoogleTaskListItem {
  id: string;
  title: string;
  updated?: string;
}

export interface GoogleTaskItem {
  id: string;
  title: string;
  notes?: string;
  status?: "needsAction" | "completed";
  due?: string;
  updated?: string;
}

export interface GmailMessageSummary {
  id: string;
  threadId: string;
  subject: string;
  from: string;
  date: string;
  snippet: string;
}

function googleAuthHeaders(accessToken: string): Record<string, string> {
  return {
    Authorization: `Bearer ${accessToken}`,
  };
}

export async function listGoogleCalendars(
  accessToken: string
): Promise<GoogleCalendarListItem[]> {
  const { data } = await connectorFetchJson<{ items?: GoogleCalendarListItem[] }>(
    "https://www.googleapis.com/calendar/v3/users/me/calendarList?maxResults=30",
    { headers: googleAuthHeaders(accessToken) }
  );
  return data.items ?? [];
}

export async function createLifeOsGoogleCalendar(
  accessToken: string,
  summary: string = "LifeOS Schedule"
): Promise<GoogleCalendarListItem> {
  const { data } = await connectorFetchJson<GoogleCalendarListItem>(
    "https://www.googleapis.com/calendar/v3/calendars",
    {
      method: "POST",
      headers: {
        ...googleAuthHeaders(accessToken),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        summary,
        description: "Dedicated LifeOS academic & personal schedule sync calendar.",
      }),
    }
  );
  return data;
}

export async function listGoogleCalendarEvents(
  accessToken: string,
  params: {
    calendarId: string;
    syncToken?: string;
    timeMin?: string;
    timeMax?: string;
    maxResults?: number;
  }
): Promise<{
  events: GoogleCalendarEventItem[];
  nextSyncToken?: string;
  syncTokenReset?: boolean;
}> {
  const search = new URLSearchParams({
    singleEvents: "true",
    maxResults: String(params.maxResults ?? 100),
  });
  if (params.syncToken) {
    search.set("syncToken", params.syncToken);
  } else {
    if (params.timeMin) search.set("timeMin", params.timeMin);
    if (params.timeMax) search.set("timeMax", params.timeMax);
    search.set("orderBy", "startTime");
  }

  try {
    const { data } = await connectorFetchJson<{
      items?: GoogleCalendarEventItem[];
      nextSyncToken?: string;
    }>(
      `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(
        params.calendarId
      )}/events?${search.toString()}`,
      { headers: googleAuthHeaders(accessToken) }
    );
    return {
      events: data.items ?? [],
      nextSyncToken: data.nextSyncToken,
    };
  } catch (err) {
    // 410 Gone means Google invalidated syncToken; fallback cleanly to full window resync
    if (err instanceof ConnectorHttpError && err.status === 410 && params.syncToken) {
      const retry = new URLSearchParams({
        singleEvents: "true",
        maxResults: String(params.maxResults ?? 100),
        orderBy: "startTime",
      });
      if (params.timeMin) retry.set("timeMin", params.timeMin);
      if (params.timeMax) retry.set("timeMax", params.timeMax);
      const { data } = await connectorFetchJson<{
        items?: GoogleCalendarEventItem[];
        nextSyncToken?: string;
      }>(
        `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(
          params.calendarId
        )}/events?${retry.toString()}`,
        { headers: googleAuthHeaders(accessToken) }
      );
      return {
        events: data.items ?? [],
        nextSyncToken: data.nextSyncToken,
        syncTokenReset: true,
      };
    }
    throw err;
  }
}

export async function createGoogleCalendarEvent(
  accessToken: string,
  calendarId: string,
  event: {
    summary: string;
    description?: string;
    location?: string;
    startTime: string;
    endTime: string;
  }
): Promise<GoogleCalendarEventItem> {
  const { data } = await connectorFetchJson<GoogleCalendarEventItem>(
    `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(
      calendarId
    )}/events`,
    {
      method: "POST",
      headers: {
        ...googleAuthHeaders(accessToken),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        summary: event.summary,
        description: event.description ?? "",
        location: event.location ?? "",
        start: { dateTime: event.startTime },
        end: { dateTime: event.endTime },
      }),
    }
  );
  return data;
}

export async function searchGoogleDriveFiles(
  accessToken: string,
  options?: {
    query?: string;
    maxResults?: number;
  }
): Promise<GoogleDriveFileItem[]> {
  const clauses = ["trashed = false"];
  if (options?.query && options.query.trim()) {
    const safeQuery = options.query.trim().replace(/['\\]/g, "");
    clauses.push(`name contains '${safeQuery}'`);
  }
  const url = new URL("https://www.googleapis.com/drive/v3/files");
  url.searchParams.set("q", clauses.join(" and "));
  url.searchParams.set("pageSize", String(Math.min(options?.maxResults ?? 20, 50)));
  url.searchParams.set(
    "fields",
    "files(id,name,mimeType,modifiedTime,webViewLink,size)"
  );
  url.searchParams.set("orderBy", "modifiedTime desc");

  const { data } = await connectorFetchJson<{ files?: GoogleDriveFileItem[] }>(
    url.toString(),
    { headers: googleAuthHeaders(accessToken) }
  );
  return data.files ?? [];
}

export async function readGoogleDriveDocumentContent(
  accessToken: string,
  fileId: string,
  mimeType: string
): Promise<string> {
  if (mimeType === "application/vnd.google-apps.document") {
    const { data } = await connectorFetchJson<string>(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
        fileId
      )}/export?mimeType=text/plain`,
      { headers: googleAuthHeaders(accessToken) }
    );
    return String(data).slice(0, 40_000);
  }
  if (mimeType === "application/vnd.google-apps.spreadsheet") {
    const { data } = await connectorFetchJson<string>(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
        fileId
      )}/export?mimeType=text/csv`,
      { headers: googleAuthHeaders(accessToken) }
    );
    return String(data).slice(0, 40_000);
  }
  if (
    mimeType.startsWith("text/") ||
    mimeType === "application/json" ||
    mimeType === "application/csv"
  ) {
    const { data } = await connectorFetchJson<string>(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`,
      { headers: googleAuthHeaders(accessToken) }
    );
    return (typeof data === "string" ? data : JSON.stringify(data)).slice(0, 40_000);
  }
  return `[Binary or non-text Drive file (${mimeType}); preview metadata linked only.]`;
}

export async function exportCsvAsGoogleSheet(
  accessToken: string,
  params: { title: string; csvContent: string }
): Promise<GoogleDriveFileItem> {
  const boundary = `lifeos_sheet_${Date.now()}`;
  const metadataPart = JSON.stringify({
    name: params.title,
    mimeType: "application/vnd.google-apps.spreadsheet",
  });
  const body = [
    `--${boundary}`,
    "Content-Type: application/json; charset=UTF-8",
    "",
    metadataPart,
    `--${boundary}`,
    "Content-Type: text/csv; charset=UTF-8",
    "",
    params.csvContent,
    `--${boundary}--`,
  ].join("\r\n");

  const { data } = await connectorFetchJson<GoogleDriveFileItem>(
    "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,modifiedTime,webViewLink",
    {
      method: "POST",
      headers: {
        ...googleAuthHeaders(accessToken),
        "Content-Type": `multipart/related; boundary=${boundary}`,
      },
      body,
    }
  );
  return data;
}

export async function listGoogleTaskLists(
  accessToken: string
): Promise<GoogleTaskListItem[]> {
  const { data } = await connectorFetchJson<{ items?: GoogleTaskListItem[] }>(
    "https://tasks.googleapis.com/tasks/v1/users/@me/lists?maxResults=25",
    { headers: googleAuthHeaders(accessToken) }
  );
  return data.items ?? [];
}

export async function listGoogleTasks(
  accessToken: string,
  taskListId: string,
  updatedMin?: string
): Promise<GoogleTaskItem[]> {
  const url = new URL(
    `https://tasks.googleapis.com/tasks/v1/lists/${encodeURIComponent(taskListId)}/tasks`
  );
  url.searchParams.set("showCompleted", "true");
  url.searchParams.set("showHidden", "false");
  url.searchParams.set("maxResults", "100");
  if (updatedMin) url.searchParams.set("updatedMin", updatedMin);

  const { data } = await connectorFetchJson<{ items?: GoogleTaskItem[] }>(
    url.toString(),
    { headers: googleAuthHeaders(accessToken) }
  );
  return data.items ?? [];
}

export async function createGoogleTask(
  accessToken: string,
  taskListId: string,
  task: { title: string; notes?: string; dueIso?: string }
): Promise<GoogleTaskItem> {
  const { data } = await connectorFetchJson<GoogleTaskItem>(
    `https://tasks.googleapis.com/tasks/v1/lists/${encodeURIComponent(taskListId)}/tasks`,
    {
      method: "POST",
      headers: {
        ...googleAuthHeaders(accessToken),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        title: task.title,
        notes: task.notes ?? "",
        due: task.dueIso,
      }),
    }
  );
  return data;
}

export async function searchGmailMessages(
  accessToken: string,
  params: { query: string; maxResults?: number }
): Promise<GmailMessageSummary[]> {
  const listUrl = new URL("https://gmail.googleapis.com/gmail/v1/users/me/messages");
  listUrl.searchParams.set("q", params.query);
  listUrl.searchParams.set("maxResults", String(Math.min(params.maxResults ?? 10, 15)));

  const { data: listData } = await connectorFetchJson<{
    messages?: Array<{ id: string; threadId: string }>;
  }>(listUrl.toString(), { headers: googleAuthHeaders(accessToken) });

  const items = listData.messages ?? [];
  const results: GmailMessageSummary[] = [];

  for (const item of items.slice(0, 8)) {
    const msgUrl = new URL(
      `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(item.id)}`
    );
    msgUrl.searchParams.set("format", "metadata");
    msgUrl.searchParams.append("metadataHeaders", "Subject");
    msgUrl.searchParams.append("metadataHeaders", "From");
    msgUrl.searchParams.append("metadataHeaders", "Date");

    const { data: msg } = await connectorFetchJson<{
      id: string;
      threadId: string;
      snippet?: string;
      payload?: { headers?: Array<{ name?: string; value?: string }> };
    }>(msgUrl.toString(), { headers: googleAuthHeaders(accessToken) });

    const headers = msg.payload?.headers ?? [];
    const getHeader = (name: string) =>
      headers.find((h) => h.name?.toLowerCase() === name.toLowerCase())?.value ?? "";

    results.push({
      id: msg.id,
      threadId: msg.threadId,
      subject: getHeader("Subject") || "(No subject)",
      from: getHeader("From") || "Unknown sender",
      date: getHeader("Date") || new Date().toISOString(),
      snippet: msg.snippet ?? "",
    });
  }

  return results;
}
