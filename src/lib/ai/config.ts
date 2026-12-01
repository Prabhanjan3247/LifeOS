import { cookies } from "next/headers";
import type { AuthContext } from "@/lib/auth/session";
import {
  DEFAULT_GEMINI_MODEL,
  PREFERRED_GEMINI_MODELS,
  normalizeGeminiModelName,
} from "@/lib/ai/models";
import {
  LIFEAI_SESSION_COOKIE,
  decryptSecret,
  encryptSecret,
  extractKeyLast4,
  hasConfiguredEncryptionKey,
  maskKeyLast4,
} from "@/lib/security/crypto";
import type {
  AIProvider,
  AiModelOption,
  AiTokenUsage,
  UserAiConfigSummary,
} from "@/types/lifeos";

export interface ResolvedRuntimeAiCredentials {
  provider: AIProvider;
  apiKey: string | null;
  keySource: "saved" | "session" | "env_dev" | "none";
  selectedModel: string;
  allowExternalAi: boolean;
  shareSensitiveContext: boolean;
  keyLast4: string | null;
  isVerified: boolean;
  lastTestedAt: string | null;
}

interface StoredCredRow {
  user_id: string;
  provider: AIProvider;
  encrypted_api_key: string | null;
  key_last4: string | null;
  selected_model: string;
  allow_external_ai: boolean;
  share_sensitive_context: boolean;
  is_verified: boolean;
  last_tested_at: string | null;
}

interface DemoAiConfigState {
  provider: AIProvider;
  selectedModel: string;
  allowExternalAi: boolean;
  shareSensitiveContext: boolean;
  isVerified: boolean;
  lastTestedAt: string | null;
  sessionTokenUsage: number;
  lifetimeTokenUsage: number;
  requestsCount: number;
  cachedModels: AiModelOption[];
}

const globalDemoAiState = globalThis as typeof globalThis & {
  __lifeosDemoAiState?: DemoAiConfigState;
};

function getDemoAiState(): DemoAiConfigState {
  if (!globalDemoAiState.__lifeosDemoAiState) {
    globalDemoAiState.__lifeosDemoAiState = {
      provider: "none",
      selectedModel: normalizeGeminiModelName(
        process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL
      ),
      allowExternalAi: false,
      shareSensitiveContext: false,
      isVerified: false,
      lastTestedAt: null,
      sessionTokenUsage: 0,
      lifetimeTokenUsage: 0,
      requestsCount: 0,
      cachedModels: [...PREFERRED_GEMINI_MODELS],
    };
  }
  return globalDemoAiState.__lifeosDemoAiState;
}

/**
 * Shared developer environment key policy:
 * NEVER expose shared developer quota to unrestricted public/demo users.
 * Only eligible when:
 * - User is an authenticated non-demo user, AND
 * - Either `NODE_ENV !== "production"` OR `ALLOW_SHARED_GEMINI_KEY === "true"`
 *   OR user's email matches optional `LIFEAI_AUTHORIZED_EMAILS` allowlist.
 */
export function isSharedDevGeminiKeyAuthorized(ctx: AuthContext): boolean {
  const envKey = process.env.GEMINI_API_KEY?.trim();
  if (!envKey || ctx.isDemo) return false;

  const allowlistRaw = process.env.LIFEAI_AUTHORIZED_EMAILS?.trim();
  if (allowlistRaw) {
    const allowed = allowlistRaw
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    if (allowed.includes(ctx.email.toLowerCase())) {
      return true;
    }
  }

  if (process.env.ALLOW_SHARED_GEMINI_KEY === "true") {
    return true;
  }

  return process.env.NODE_ENV !== "production";
}

async function readSessionCookieSecret(): Promise<{
  apiKey: string | null;
  last4: string | null;
  provider?: AIProvider;
}> {
  try {
    const cookieStore = await cookies();
    const raw = cookieStore.get(LIFEAI_SESSION_COOKIE)?.value;
    if (!raw) return { apiKey: null, last4: null };
    const decoded = decryptSecret(raw);
    const parsed = JSON.parse(decoded) as { key?: string; provider?: AIProvider };
    if (!parsed.key) return { apiKey: null, last4: null };
    return {
      apiKey: parsed.key,
      last4: extractKeyLast4(parsed.key),
      provider: parsed.provider,
    };
  } catch {
    return { apiKey: null, last4: null };
  }
}

export async function writeSessionCookieSecret(
  apiKey: string,
  provider: AIProvider
): Promise<void> {
  const payload = JSON.stringify({ key: apiKey.trim(), provider });
  const encrypted = encryptSecret(payload);
  const cookieStore = await cookies();
  cookieStore.set(LIFEAI_SESSION_COOKIE, encrypted, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    // Session cookie (omitting maxAge clears when browser session ends)
  });
}

export async function clearSessionCookieSecret(): Promise<void> {
  try {
    const cookieStore = await cookies();
    cookieStore.delete(LIFEAI_SESSION_COOKIE);
  } catch {
    // Ignore outside request cookie context
  }
}

async function fetchStoredCredRow(ctx: AuthContext): Promise<StoredCredRow | null> {
  if (ctx.isDemo || !ctx.supabase) return null;
  try {
    const { data, error } = await ctx.supabase
      .from("user_ai_credentials")
      .select(
        "user_id, provider, encrypted_api_key, key_last4, selected_model, allow_external_ai, share_sensitive_context, is_verified, last_tested_at"
      )
      .eq("user_id", ctx.userId)
      .maybeSingle();
    if (error || !data) return null;
    return data as StoredCredRow;
  } catch {
    return null;
  }
}

export async function resolveUserAiCredentials(
  ctx: AuthContext,
  fallbackProfileProvider: AIProvider = "none"
): Promise<ResolvedRuntimeAiCredentials> {
  const defaultModel = normalizeGeminiModelName(
    process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL
  );
  const sessionSecret = await readSessionCookieSecret();

  if (ctx.isDemo || !ctx.supabase) {
    const demo = getDemoAiState();
    const hasSessionKey = Boolean(sessionSecret.apiKey);
    const effectiveProvider: AIProvider = hasSessionKey
      ? sessionSecret.provider || (demo.provider !== "none" ? demo.provider : "gemini")
      : demo.provider !== "none"
        ? demo.provider
        : fallbackProfileProvider;

    return {
      provider: hasSessionKey || effectiveProvider === "gemini" ? effectiveProvider : "none",
      apiKey: hasSessionKey ? sessionSecret.apiKey : null,
      keySource: hasSessionKey ? "session" : "none",
      selectedModel: demo.selectedModel || defaultModel,
      allowExternalAi: hasSessionKey ? true : demo.allowExternalAi,
      shareSensitiveContext: demo.shareSensitiveContext,
      keyLast4: sessionSecret.last4,
      isVerified: hasSessionKey ? demo.isVerified : false,
      lastTestedAt: demo.lastTestedAt,
    };
  }

  const stored = await fetchStoredCredRow(ctx);
  let decryptedSavedKey: string | null = null;
  if (stored?.encrypted_api_key) {
    try {
      decryptedSavedKey = decryptSecret(stored.encrypted_api_key);
    } catch {
      decryptedSavedKey = null;
    }
  }

  const effectiveProvider: AIProvider =
    stored?.provider ?? fallbackProfileProvider ?? "none";

  if (sessionSecret.apiKey) {
    return {
      provider: effectiveProvider === "none" ? "gemini" : effectiveProvider,
      apiKey: sessionSecret.apiKey,
      keySource: "session",
      selectedModel: stored?.selected_model || defaultModel,
      allowExternalAi: stored?.allow_external_ai ?? true,
      shareSensitiveContext: stored?.share_sensitive_context ?? false,
      keyLast4: sessionSecret.last4,
      isVerified: stored?.is_verified ?? false,
      lastTestedAt: stored?.last_tested_at ?? null,
    };
  }

  if (decryptedSavedKey) {
    return {
      provider: effectiveProvider === "none" ? "gemini" : effectiveProvider,
      apiKey: decryptedSavedKey,
      keySource: "saved",
      selectedModel: stored?.selected_model || defaultModel,
      allowExternalAi: stored?.allow_external_ai ?? false,
      shareSensitiveContext: stored?.share_sensitive_context ?? false,
      keyLast4: stored?.key_last4 ?? extractKeyLast4(decryptedSavedKey),
      isVerified: stored?.is_verified ?? false,
      lastTestedAt: stored?.last_tested_at ?? null,
    };
  }

  const devAllowed = isSharedDevGeminiKeyAuthorized(ctx);
  if (devAllowed && effectiveProvider === "gemini" && process.env.GEMINI_API_KEY) {
    return {
      provider: "gemini",
      apiKey: process.env.GEMINI_API_KEY.trim(),
      keySource: "env_dev",
      selectedModel: stored?.selected_model || defaultModel,
      allowExternalAi: stored?.allow_external_ai ?? true,
      shareSensitiveContext: stored?.share_sensitive_context ?? false,
      keyLast4: null,
      isVerified: true,
      lastTestedAt: stored?.last_tested_at ?? null,
    };
  }

  return {
    provider: effectiveProvider,
    apiKey: null,
    keySource: "none",
    selectedModel: stored?.selected_model || defaultModel,
    allowExternalAi: stored?.allow_external_ai ?? false,
    shareSensitiveContext: stored?.share_sensitive_context ?? false,
    keyLast4: stored?.key_last4 ?? null,
    isVerified: false,
    lastTestedAt: stored?.last_tested_at ?? null,
  };
}

export async function getUserAiConfigSummary(
  ctx: AuthContext,
  options?: {
    fallbackProfileProvider?: AIProvider;
    models?: AiModelOption[];
  }
): Promise<UserAiConfigSummary> {
  const creds = await resolveUserAiCredentials(ctx, options?.fallbackProfileProvider);
  let sessionTotalTokens = 0;
  let lifetimeTotalTokens = 0;
  let requestsCount = 0;

  if (ctx.isDemo || !ctx.supabase) {
    const demo = getDemoAiState();
    sessionTotalTokens = demo.sessionTokenUsage;
    lifetimeTotalTokens = demo.lifetimeTokenUsage;
    requestsCount = demo.requestsCount;
  } else {
    try {
      const { data: usageRows } = await ctx.supabase
        .from("user_ai_usage")
        .select("total_tokens, created_at")
        .eq("user_id", ctx.userId)
        .order("created_at", { ascending: false })
        .limit(500);
      const rows = (usageRows ?? []) as Array<{ total_tokens: number; created_at: string }>;
      requestsCount = rows.length;
      const todayPrefix = new Date().toISOString().slice(0, 10);
      for (const row of rows) {
        const tokens = Number(row.total_tokens) || 0;
        lifetimeTotalTokens += tokens;
        if (String(row.created_at).startsWith(todayPrefix)) {
          sessionTotalTokens += tokens;
        }
      }
    } catch {
      // Usage table might not exist before migration 0004 is applied
    }
  }

  return {
    provider: creds.provider,
    selectedModel: creds.selectedModel,
    keyConfigured: Boolean(creds.apiKey),
    keySource: creds.keySource,
    keyLast4: creds.keyLast4,
    maskedKey: maskKeyLast4(creds.keyLast4),
    isVerified: creds.isVerified,
    lastTestedAt: creds.lastTestedAt,
    allowExternalAi: creds.allowExternalAi,
    shareSensitiveContext: creds.shareSensitiveContext,
    encryptionConfigured: hasConfiguredEncryptionKey(),
    sharedDevKeyAvailable: isSharedDevGeminiKeyAuthorized(ctx),
    tokenUsage: {
      sessionTotalTokens,
      lifetimeTotalTokens,
      requestsCount,
    },
    models: options?.models ?? getDemoAiState().cachedModels,
  };
}

export async function saveUserAiConfig(
  ctx: AuthContext,
  input: {
    provider: AIProvider;
    selectedModel?: string;
    apiKey?: string;
    persistence?: "saved" | "session";
    allowExternalAi?: boolean;
    shareSensitiveContext?: boolean;
    isVerified?: boolean;
    lastTestedAt?: string | null;
    discoveredModels?: AiModelOption[];
  }
): Promise<void> {
  const cleanModel = normalizeGeminiModelName(
    input.selectedModel || process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL
  );

  if (input.discoveredModels && input.discoveredModels.length > 0) {
    getDemoAiState().cachedModels = input.discoveredModels;
  }

  if (input.apiKey && input.apiKey.trim()) {
    const cleanKey = input.apiKey.trim();
    if (input.persistence === "session" || ctx.isDemo || !ctx.supabase) {
      await writeSessionCookieSecret(cleanKey, input.provider);
    }
  }

  if (ctx.isDemo || !ctx.supabase) {
    const demo = getDemoAiState();
    demo.provider = input.provider;
    demo.selectedModel = cleanModel;
    if (typeof input.allowExternalAi === "boolean") {
      demo.allowExternalAi = input.allowExternalAi;
    }
    if (typeof input.shareSensitiveContext === "boolean") {
      demo.shareSensitiveContext = input.shareSensitiveContext;
    }
    if (typeof input.isVerified === "boolean") {
      demo.isVerified = input.isVerified;
    }
    if (input.lastTestedAt !== undefined) {
      demo.lastTestedAt = input.lastTestedAt;
    }
    return;
  }

  const existing = await fetchStoredCredRow(ctx);
  let encryptedApiKey = existing?.encrypted_api_key ?? null;
  let keyLast4 = existing?.key_last4 ?? null;

  if (input.apiKey && input.apiKey.trim()) {
    const cleanKey = input.apiKey.trim();
    if (input.persistence === "session") {
      await writeSessionCookieSecret(cleanKey, input.provider);
    } else {
      encryptedApiKey = encryptSecret(cleanKey);
      keyLast4 = extractKeyLast4(cleanKey);
      // Clear any leftover session-only cookie when saving persistently
      await clearSessionCookieSecret();
    }
  }

  const upsertPayload = {
    user_id: ctx.userId,
    provider: input.provider,
    encrypted_api_key: encryptedApiKey,
    key_last4: keyLast4,
    selected_model: cleanModel,
    allow_external_ai: input.allowExternalAi ?? existing?.allow_external_ai ?? false,
    share_sensitive_context:
      input.shareSensitiveContext ?? existing?.share_sensitive_context ?? false,
    is_verified: input.isVerified ?? existing?.is_verified ?? false,
    last_tested_at:
      input.lastTestedAt !== undefined
        ? input.lastTestedAt
        : existing?.last_tested_at ?? null,
  };

  const { error: credErr } = await ctx.supabase
    .from("user_ai_credentials")
    .upsert(upsertPayload, { onConflict: "user_id" });
  if (credErr) throw credErr;

  await ctx.supabase
    .from("profiles")
    .update({ ai_provider: input.provider })
    .eq("id", ctx.userId);
}

export async function removeUserAiKey(ctx: AuthContext): Promise<void> {
  await clearSessionCookieSecret();

  if (ctx.isDemo || !ctx.supabase) {
    const demo = getDemoAiState();
    demo.provider = "none";
    demo.isVerified = false;
    demo.allowExternalAi = false;
    demo.lastTestedAt = null;
    demo.cachedModels = [...PREFERRED_GEMINI_MODELS];
    return;
  }

  const { error } = await ctx.supabase
    .from("user_ai_credentials")
    .upsert(
      {
        user_id: ctx.userId,
        provider: "none",
        encrypted_api_key: null,
        key_last4: null,
        allow_external_ai: false,
        is_verified: false,
        last_tested_at: null,
      },
      { onConflict: "user_id" }
    );
  if (error) throw error;

  await ctx.supabase
    .from("profiles")
    .update({ ai_provider: "none" })
    .eq("id", ctx.userId);
}

export async function recordAiTokenUsage(
  ctx: AuthContext,
  params: {
    conversationId?: string | null;
    provider: string;
    model: string;
    usage: AiTokenUsage;
  }
): Promise<void> {
  const total =
    params.usage.total_tokens ||
    params.usage.prompt_tokens + params.usage.completion_tokens;
  if (total <= 0) return;

  if (ctx.isDemo || !ctx.supabase) {
    const demo = getDemoAiState();
    demo.sessionTokenUsage += total;
    demo.lifetimeTokenUsage += total;
    demo.requestsCount += 1;
    return;
  }

  try {
    await ctx.supabase.from("user_ai_usage").insert({
      user_id: ctx.userId,
      conversation_id: params.conversationId || null,
      provider: params.provider,
      model: params.model,
      prompt_tokens: params.usage.prompt_tokens,
      completion_tokens: params.usage.completion_tokens,
      total_tokens: total,
    });
  } catch {
    // Non-fatal if usage table isn't migrated yet
  }
}
