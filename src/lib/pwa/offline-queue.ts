export interface OfflineQueuedDraft {
  id: string;
  endpoint: string;
  method: "POST";
  body: Record<string, unknown>;
  createdAt: string;
  label: string;
}

const OFFLINE_QUEUE_KEY = "lifeos_offline_queue_v1";

export function loadOfflineQueue(): OfflineQueuedDraft[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(OFFLINE_QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as OfflineQueuedDraft[]) : [];
  } catch {
    return [];
  }
}

export function enqueueOfflineDraft(draft: Omit<OfflineQueuedDraft, "id" | "createdAt">): void {
  if (typeof window === "undefined") return;
  const current = loadOfflineQueue();
  current.push({
    ...draft,
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
  });
  localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(current.slice(-25)));
}

export async function flushOfflineQueue(): Promise<{ synced: number; remaining: number }> {
  if (typeof window === "undefined" || !navigator.onLine) {
    return { synced: 0, remaining: loadOfflineQueue().length };
  }
  const items = loadOfflineQueue();
  if (items.length === 0) return { synced: 0, remaining: 0 };

  const failed: OfflineQueuedDraft[] = [];
  let synced = 0;

  for (const item of items) {
    try {
      const res = await fetch(item.endpoint, {
        method: item.method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(item.body),
      });
      if (res.ok) synced += 1;
      else failed.push(item);
    } catch {
      failed.push(item);
    }
  }

  localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(failed));
  return { synced, remaining: failed.length };
}
