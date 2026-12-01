import type { AiModelOption } from "@/types/lifeos";

export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";

export const PREFERRED_GEMINI_MODELS: AiModelOption[] = [
  {
    id: "gemini-3.5-flash-lite",
    label: "Gemini 3.5 Flash-Lite",
    description: "Efficient default for everyday LifeAI reasoning and tool calls",
    tier: "efficient",
    supportsChat: true,
    supportsFunctionCalling: true,
  },
  {
    id: "gemini-3.8-flash",
    label: "Gemini 3.8 Flash",
    description: "Advanced reasoning across multi-module personal context",
    tier: "reasoning",
    supportsChat: true,
    supportsFunctionCalling: true,
  },
  {
    id: "gemini-4-hydrogen",
    label: "Gemini 4 Hydrogen",
    description: "Optional frontier reasoning model where provisioned",
    tier: "advanced",
    supportsChat: true,
    supportsFunctionCalling: true,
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

const EXCLUDED_MODEL_PATTERNS = [
  "embedding",
  "imagen",
  "veo",
  "aqa",
  "tts",
  "audio",
  "live",
  "robotics",
  "computer-use",
  "image",
  "nano-banana",
  "deep-research",
];

export function normalizeGeminiModelName(name: string): string {
  return name.replace(/^models\//, "").trim();
}

export function isChatCapableGeminiModel(
  modelId: string,
  supportedActions?: string[]
): boolean {
  const clean = normalizeGeminiModelName(modelId).toLowerCase();
  if (!clean.includes("gemini")) return false;
  if (EXCLUDED_MODEL_PATTERNS.some((pat) => clean.includes(pat))) return false;
  if (
    supportedActions &&
    supportedActions.length > 0 &&
    !supportedActions.includes("generateContent")
  ) {
    return false;
  }
  return true;
}

/**
 * Conservative USD estimate for published Flash-Lite / Flash pricing tiers per 1M tokens.
 * Returns 0 for deterministic or free/unpriced local runs.
 */
export function estimateGeminiTokenCostUsd(
  model: string,
  promptTokens: number,
  completionTokens: number
): number {
  const lower = model.toLowerCase();
  if (!lower || lower.includes("deterministic")) return 0;
  // Flash-Lite / Flash reference tiers ($0.10/1M in, $0.40/1M out; Pro higher)
  const isProTier = lower.includes("pro") || lower.includes("hydrogen");
  const inputRatePerMillion = isProTier ? 1.25 : lower.includes("lite") ? 0.075 : 0.15;
  const outputRatePerMillion = isProTier ? 5.0 : lower.includes("lite") ? 0.3 : 0.6;
  const cost =
    (promptTokens / 1_000_000) * inputRatePerMillion +
    (completionTokens / 1_000_000) * outputRatePerMillion;
  return Math.round(cost * 1_000_000) / 1_000_000;
}

export function mergeDiscoveredModels(
  discoveredIds: Array<{ id: string; displayName?: string; description?: string }>
): AiModelOption[] {
  const discoveredMap = new Map(
    discoveredIds
      .filter((m) => isChatCapableGeminiModel(m.id))
      .map((m) => [normalizeGeminiModelName(m.id), m])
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
      description: meta.description || "Verified chat & function-calling Gemini model",
      tier: "discovered",
      available: true,
      supportsChat: true,
      supportsFunctionCalling: true,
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
    discoveredModels.filter((m) => m.available !== false && m.supportsChat !== false).map((m) => m.id)
  );

  if (discoveredModels.length === 0 || availableIds.has(cleanRequested)) {
    return { chosen: cleanRequested };
  }

  for (const candidate of FALLBACK_GEMINI_CANDIDATES) {
    if (availableIds.has(candidate)) {
      return { chosen: candidate, fallbackFrom: cleanRequested };
    }
  }

  const firstDiscovered = discoveredModels.find((m) => m.available && m.supportsChat !== false);
  if (firstDiscovered) {
    return { chosen: firstDiscovered.id, fallbackFrom: cleanRequested };
  }

  return { chosen: cleanRequested };
}
