import type { AiModelOption } from "@/types/lifeos";

export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";

export const PREFERRED_GEMINI_MODELS: AiModelOption[] = [
  {
    id: "gemini-3.5-flash-lite",
    label: "Gemini 3.5 Flash-Lite",
    description: "Efficient default for everyday LifeAI reasoning and tool calls",
    tier: "efficient",
  },
  {
    id: "gemini-3.8-flash",
    label: "Gemini 3.8 Flash",
    description: "Advanced reasoning across multi-module personal context",
    tier: "reasoning",
  },
  {
    id: "gemini-4-hydrogen",
    label: "Gemini 4 Hydrogen",
    description: "Optional frontier reasoning model where provisioned",
    tier: "advanced",
  },
];

export const FALLBACK_GEMINI_CANDIDATES = [
  "gemini-3.5-flash-lite",
  "gemini-3.8-flash",
  "gemini-4-hydrogen",
  "gemini-2.5-flash-lite",
  "gemini-2.5-flash",
  "gemini-2.5-pro",
  "gemini-2.0-flash",
];

export function normalizeGeminiModelName(name: string): string {
  return name.replace(/^models\//, "").trim();
}

export function mergeDiscoveredModels(
  discoveredIds: Array<{ id: string; displayName?: string; description?: string }>
): AiModelOption[] {
  const discoveredMap = new Map(
    discoveredIds.map((m) => [normalizeGeminiModelName(m.id), m])
  );
  const results: AiModelOption[] = [];
  const seen = new Set<string>();

  for (const preferred of PREFERRED_GEMINI_MODELS) {
    const live = discoveredMap.get(preferred.id);
    seen.add(preferred.id);
    results.push({
      ...preferred,
      available: discoveredMap.size > 0 ? Boolean(live) : undefined,
      description: live
        ? preferred.description
        : discoveredMap.size > 0
          ? `${preferred.description} (not yet listed on this key)`
          : preferred.description,
    });
  }

  for (const [id, meta] of discoveredMap.entries()) {
    if (seen.has(id)) continue;
    seen.add(id);
    results.push({
      id,
      label: meta.displayName || id,
      description: meta.description || "Available Gemini model discovered from provider API",
      tier: "discovered",
      available: true,
    });
  }

  return results;
}

export function pickBestAvailableModel(
  requestedModel: string | undefined,
  discoveredModels: AiModelOption[]
): { chosen: string; fallbackFrom?: string } {
  const cleanRequested = normalizeGeminiModelName(
    requestedModel || process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL
  );

  const availableIds = new Set(
    discoveredModels.filter((m) => m.available !== false).map((m) => m.id)
  );

  if (discoveredModels.length === 0 || availableIds.has(cleanRequested)) {
    return { chosen: cleanRequested };
  }

  for (const candidate of FALLBACK_GEMINI_CANDIDATES) {
    if (availableIds.has(candidate)) {
      return { chosen: candidate, fallbackFrom: cleanRequested };
    }
  }

  const firstDiscovered = discoveredModels.find((m) => m.available);
  if (firstDiscovered) {
    return { chosen: firstDiscovered.id, fallbackFrom: cleanRequested };
  }

  return { chosen: cleanRequested };
}
