import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { ApiError, handleApiError } from "@/lib/api/http";
import { requireAuthContext } from "@/lib/auth/session";
import {
  buildProviderAuthorizationUrl,
  generatePkcePair,
  OAUTH_STATE_COOKIE_NAME,
  resolveSafeAppOrigin,
  signOAuthState,
} from "@/lib/connectors/oauth";
import {
  getConnectorDefinition,
  getMissingEnvVarsForProvider,
} from "@/lib/connectors/registry";
import type { ConnectorProviderId } from "@/lib/connectors/types";

export async function GET(
  req: Request,
  context: { params: Promise<{ provider: string }> }
) {
  try {
    const ctx = await requireAuthContext("connectors:oauth_start");
    const { provider } = await context.params;
    const providerId = provider as ConnectorProviderId;

    const def = getConnectorDefinition(providerId);
    if (!def || !def.implemented) {
      throw new ApiError(
        400,
        "CONNECTOR_UNAVAILABLE",
        "This connector does not currently support live OAuth authorization."
      );
    }

    if (ctx.isDemo) {
      throw new ApiError(
        403,
        "DEMO_OAUTH_BLOCKED",
        "Live external OAuth sign-in is disabled inside Demo Mode. Sign into your LifeOS account to connect real external apps."
      );
    }

    const missingEnv = getMissingEnvVarsForProvider(def, ctx.isDemo);
    if (missingEnv.length > 0) {
      throw new ApiError(
        503,
        "CONNECTOR_SETUP_REQUIRED",
        `Administrator configuration missing: ${missingEnv.join(", ")}`
      );
    }

    const url = new URL(req.url);
    const requestedScopesParam = url.searchParams.get("scopes");
    const requestedScopes = requestedScopesParam
      ? requestedScopesParam
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
      : def.availablePermissions.filter((p) => p.defaultSelected).map((p) => p.scope);

    const { codeVerifier, codeChallenge } = generatePkcePair();
    const stateToken = signOAuthState({
      userId: ctx.userId,
      providerId,
      nonce: crypto.randomBytes(16).toString("hex"),
      codeVerifier,
      scopes: requestedScopes,
      returnTo: "/settings?section=integrations",
      issuedAt: Date.now(),
    });

    const origin = resolveSafeAppOrigin(req);
    const authorizationUrl = buildProviderAuthorizationUrl({
      providerId,
      origin,
      stateToken,
      codeChallenge,
      requestedScopes,
    });

    const res = NextResponse.redirect(authorizationUrl);
    res.cookies.set(OAUTH_STATE_COOKIE_NAME, stateToken, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      maxAge: 900,
      path: "/",
    });
    return res;
  } catch (err) {
    return handleApiError(err);
  }
}
