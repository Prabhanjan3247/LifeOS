import { z } from "zod";
import { ApiError, handleApiError, ok } from "@/lib/api/http";
import {
  getUserAiConfigSummary,
  removeUserAiKey,
  resolveUserAiCredentials,
  saveUserAiConfig,
} from "@/lib/ai/config";
import { getAiProviderAdapter } from "@/lib/ai/provider";
import { requireAuthContext } from "@/lib/auth/session";
import { getProfile, recordAuditLog } from "@/lib/data/repository";
import { hasConfiguredEncryptionKey } from "@/lib/security/crypto";

const SaveAiConfigSchema = z.object({
  provider: z.enum(["none", "gemini", "openai", "anthropic"]).default("none"),
  selectedModel: z.string().min(1).max(120).optional(),
  apiKey: z.string().max(400).optional(),
  persistence: z.enum(["saved", "session"]).default("saved"),
  allowExternalAi: z.boolean().optional(),
  shareSensitiveContext: z.boolean().optional(),
  modulePermissions: z
    .object({
      finance: z.boolean().optional(),
      academics: z.boolean().optional(),
      time: z.boolean().optional(),
      career: z.boolean().optional(),
      habits: z.boolean().optional(),
      notes: z.boolean().optional(),
      vault: z.boolean().optional(),
    })
    .optional(),
  dailyTokenLimit: z.number().int().min(1000).max(5_000_000).optional(),
});

const ActionAiConfigSchema = z.object({
  action: z.enum(["test_connection", "refresh_models"]),
  provider: z.enum(["none", "gemini", "openai", "anthropic"]).default("gemini"),
  selectedModel: z.string().min(1).max(120).optional(),
  apiKey: z.string().max(400).optional(),
});

export async function GET(req: Request) {
  try {
    const ctx = await requireAuthContext("ai_config:get");
    const url = new URL(req.url);
    const refresh = url.searchParams.get("refresh") === "1";

    const profile = await getProfile(ctx);
    const creds = await resolveUserAiCredentials(ctx, profile.ai_provider);
    const adapter = getAiProviderAdapter(creds.provider === "none" ? "gemini" : creds.provider);

    let models;
    if (creds.apiKey && (creds.provider === "gemini" || refresh)) {
      try {
        models = await adapter.listModels(creds.apiKey, refresh);
      } catch {
        models = undefined;
      }
    }

    const summary = await getUserAiConfigSummary(ctx, {
      fallbackProfileProvider: profile.ai_provider,
      models,
    });

    return ok({ config: summary });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PUT(req: Request) {
  try {
    const ctx = await requireAuthContext("ai_config:put");
    const body = SaveAiConfigSchema.parse(await req.json());
    const profile = await getProfile(ctx);

    const adapter = getAiProviderAdapter(body.provider);
    if (body.provider !== "none" && !adapter.isSupported) {
      throw new ApiError(
        400,
        "UNSUPPORTED_PROVIDER",
        `${adapter.name} is an architectural stub and is not yet enabled in this release.`
      );
    }

    const trimmedKey = body.apiKey?.trim() || undefined;
    if (trimmedKey && body.persistence === "saved") {
      if (ctx.isDemo || !ctx.supabase) {
        throw new ApiError(
          400,
          "DEMO_SESSION_ONLY",
          "Demo Mode supports Session-Only API keys in encrypted HTTP-only cookies. Sign in with an account to save persistent encrypted keys."
        );
      }
      if (process.env.NODE_ENV === "production" && !hasConfiguredEncryptionKey()) {
        throw new ApiError(
          503,
          "ENCRYPTION_KEY_MISSING",
          "LIFEAI_ENCRYPTION_KEY is not configured on the server. Use Session-Only mode or configure LIFEAI_ENCRYPTION_KEY in Vercel."
        );
      }
    }

    let isVerified: boolean | undefined;
    let lastTestedAt: string | null | undefined;
    let chosenModel = body.selectedModel;
    let discoveredModels;

    if (trimmedKey && body.provider === "gemini") {
      const test = await adapter.testConnection(trimmedKey, body.selectedModel);
      isVerified = test.ok;
      lastTestedAt = test.ok ? new Date().toISOString() : null;
      if (test.ok && test.activeModel) {
        chosenModel = test.activeModel;
      }
      discoveredModels = test.models;
    }

    await saveUserAiConfig(ctx, {
      provider: body.provider,
      selectedModel: chosenModel,
      apiKey: trimmedKey,
      persistence: ctx.isDemo ? "session" : body.persistence,
      allowExternalAi: body.allowExternalAi,
      shareSensitiveContext: body.shareSensitiveContext,
      modulePermissions: body.modulePermissions,
      dailyTokenLimit: body.dailyTokenLimit,
      isVerified,
      lastTestedAt,
      discoveredModels,
    });

    await recordAuditLog(ctx, {
      action: "lifeai.config_updated",
      entity_type: "user_ai_credentials",
      entity_id: ctx.userId,
      metadata: {
        provider: body.provider,
        selectedModel: chosenModel || null,
        persistence: ctx.isDemo ? "session" : body.persistence,
        keyUpdated: Boolean(trimmedKey),
        allowExternalAi: body.allowExternalAi,
        shareSensitiveContext: body.shareSensitiveContext,
      },
    });

    const summary = await getUserAiConfigSummary(ctx, {
      fallbackProfileProvider: profile.ai_provider,
      models: discoveredModels,
    });

    return ok({
      config: summary,
      verificationMessage:
        trimmedKey && isVerified === false
          ? "Configuration saved, but Gemini could not verify the key. Check Test Connection details."
          : undefined,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    const ctx = await requireAuthContext("ai_config:post");
    const body = ActionAiConfigSchema.parse(await req.json());
    const profile = await getProfile(ctx);
    const existingCreds = await resolveUserAiCredentials(ctx, profile.ai_provider);

    const effectiveKey = body.apiKey?.trim() || existingCreds.apiKey || "";
    const adapter = getAiProviderAdapter(body.provider);

    if (!adapter.isSupported) {
      return ok({
        ok: false,
        status: "unsupported",
        message: `${adapter.name} is not yet active in this release.`,
      });
    }

    if (body.provider === "none") {
      const result = await adapter.testConnection("");
      return ok({ ...result, models: await adapter.listModels() });
    }

    if (body.action === "refresh_models") {
      if (!effectiveKey) {
        return ok({
          ok: false,
          status: "invalid_key",
          message: "Enter or save a Gemini API key to refresh live models from Google AI.",
          models: await adapter.listModels(),
        });
      }
      try {
        const models = await adapter.listModels(effectiveKey, true);
        return ok({
          ok: true,
          status: "connected",
          message: `Refreshed ${models.length} Gemini model option(s) from Google API.`,
          models,
        });
      } catch (err) {
        return ok({
          ok: false,
          status: "unavailable",
          message: err instanceof Error ? err.message : "Failed to fetch model list.",
          models: await adapter.listModels(),
        });
      }
    }

    const result = await adapter.testConnection(
      effectiveKey,
      body.selectedModel || existingCreds.selectedModel
    );

    // Update verified status only if testing the already-configured key
    if (!body.apiKey?.trim() && existingCreds.keySource !== "none" && !ctx.isDemo && ctx.supabase) {
      await saveUserAiConfig(ctx, {
        provider: body.provider,
        selectedModel: result.activeModel || existingCreds.selectedModel,
        isVerified: result.ok,
        lastTestedAt: result.ok ? new Date().toISOString() : null,
        discoveredModels: result.models,
      });
    }

    return ok(result);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE() {
  try {
    const ctx = await requireAuthContext("ai_config:delete");
    await removeUserAiKey(ctx);
    await recordAuditLog(ctx, {
      action: "lifeai.key_removed",
      entity_type: "user_ai_credentials",
      entity_id: ctx.userId,
    });
    const summary = await getUserAiConfigSummary(ctx, { fallbackProfileProvider: "none" });
    return ok({ config: summary, removed: true });
  } catch (err) {
    return handleApiError(err);
  }
}
