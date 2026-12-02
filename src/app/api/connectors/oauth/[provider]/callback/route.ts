import { NextRequest, NextResponse } from "next/server";
import { requireAuthContext } from "@/lib/auth/session";
import {
  exchangeOAuthCodeForTokens,
  OAUTH_STATE_COOKIE_NAME,
  resolveSafeAppOrigin,
  verifySignedOAuthState,
} from "@/lib/connectors/oauth";
import { getConnectorDefinition } from "@/lib/connectors/registry";
import {
  appendConnectorAuditLog,
  runConnectorSync,
  upsertOAuthConnection,
} from "@/lib/connectors/sync-engine";
import { redactSecrets } from "@/lib/security/crypto";
import type { ConnectorProviderId } from "@/lib/connectors/types";

function redirectWithStatus(origin: string, params: Record<string, string>) {
  const dest = new URL("/settings", origin);
  dest.searchParams.set("section", "integrations");
  for (const [k, v] of Object.entries(params)) {
    dest.searchParams.set(k, v);
  }
  const res = NextResponse.redirect(dest.toString());
  res.cookies.delete(OAUTH_STATE_COOKIE_NAME);
  return res;
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ provider: string }> }
) {
  const origin = resolveSafeAppOrigin(req);
  const { provider } = await context.params;
  const providerId = provider as ConnectorProviderId;
  const url = new URL(req.url);

  const oauthError = url.searchParams.get("error");
  if (oauthError) {
    return redirectWithStatus(origin, {
      connectorError: `${providerId}: ${url.searchParams.get("error_description") || oauthError}`,
    });
  }

  try {
    const ctx = await requireAuthContext("connectors:oauth_callback");
    if (ctx.isDemo) {
      return redirectWithStatus(origin, {
        connectorError: "OAuth callback rejected inside Demo Mode.",
      });
    }

    const def = getConnectorDefinition(providerId);
    if (!def || !def.implemented) {
      return redirectWithStatus(origin, { connectorError: "Unknown or inactive connector." });
    }

    const stateParam = url.searchParams.get("state") ?? "";
    const codeParam = url.searchParams.get("code") ?? "";
    const cookieState = req.cookies.get(OAUTH_STATE_COOKIE_NAME)?.value ?? "";

    if (!stateParam || !codeParam || !cookieState || stateParam !== cookieState) {
      await appendConnectorAuditLog(ctx, {
        provider_id: providerId,
        action: "oauth_callback_rejected",
        status: "error",
        details: { reason: "State cookie mismatch or missing authorization code" },
      });
      return redirectWithStatus(origin, {
        connectorError: "OAuth security verification failed (state mismatch). Please retry.",
      });
    }

    const verifiedState = verifySignedOAuthState(stateParam, ctx.userId, providerId);
    const redirectUri = `${origin}/api/connectors/oauth/${providerId}/callback`;

    const exchanged = await exchangeOAuthCodeForTokens({
      providerId,
      code: codeParam,
      codeVerifier: verifiedState.codeVerifier,
      redirectUri,
    });

    const expiresIn = exchanged.expiresAt
      ? Math.max(60, Math.round((new Date(exchanged.expiresAt).getTime() - Date.now()) / 1000))
      : undefined;

    await upsertOAuthConnection(ctx, {
      providerId,
      accessToken: exchanged.accessToken,
      refreshToken: exchanged.refreshToken ?? undefined,
      expiresIn,
      tokenType: exchanged.tokenType,
      scope: exchanged.scope,
      accountEmail: exchanged.accountEmail,
      accountName: exchanged.accountName,
      accountAvatarUrl: exchanged.accountAvatarUrl,
      externalAccountId: exchanged.externalAccountId,
    });

    try {
      await runConnectorSync({ ctx, providerId, triggerType: "manual" });
    } catch {
      // Connection is established; user can review logs or adjust permissions in Integrations Center.
    }

    return redirectWithStatus(origin, { connected: providerId });
  } catch (err) {
    const msg = redactSecrets(err instanceof Error ? err.message : "OAuth callback failed");
    return redirectWithStatus(origin, { connectorError: msg });
  }
}
