import crypto from "node:crypto";
import type {
  ConnectorProviderId,
  IntegrationConnection,
  IntegrationCredentialRecord,
} from "@/lib/connectors/types";
import { getConnectorDefinition } from "@/lib/connectors/registry";
import { decryptSecret, encryptSecret, redactSecrets } from "@/lib/security/crypto";

export const OAUTH_STATE_COOKIE_NAME = "lifeos_oauth_state";

export interface OAuthStatePayload {
  userId: string;
  providerId: ConnectorProviderId;
  nonce: string;
  codeVerifier: string;
  scopes: string[];
  returnTo: string;
  issuedAt: number;
}

function resolveStateSigningKey(): Buffer {
  const raw =
    process.env.LIFEAI_ENCRYPTION_KEY?.trim() ||
    process.env.GOOGLE_CLIENT_SECRET?.trim() ||
    process.env.GITHUB_CLIENT_SECRET?.trim() ||
    process.env.CRON_SECRET?.trim();
  if (raw) {
    return crypto.createHash("sha256").update(`oauth-state:${raw}`, "utf8").digest();
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error("Missing LIFEAI_ENCRYPTION_KEY for OAuth state validation.");
  }
  return crypto.createHash("sha256").update(`oauth-state-dev:${process.pid}`, "utf8").digest();
}

export function generatePkcePair(): { codeVerifier: string; codeChallenge: string } {
  const codeVerifier = crypto.randomBytes(32).toString("base64url");
  const codeChallenge = crypto
    .createHash("sha256")
    .update(codeVerifier, "ascii")
    .digest("base64url");
  return { codeVerifier, codeChallenge };
}

export function signOAuthState(payload: OAuthStatePayload): string {
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto
    .createHmac("sha256", resolveStateSigningKey())
    .update(encoded)
    .digest("base64url");
  return `${encoded}.${sig}`;
}

export function verifySignedOAuthState(
  token: string,
  expectedUserId: string,
  expectedProviderId: ConnectorProviderId
): OAuthStatePayload {
  const parts = token.split(".");
  if (parts.length !== 2) {
    throw new Error("Invalid OAuth state format.");
  }
  const [encoded, providedSig] = parts;
  const expectedSig = crypto
    .createHmac("sha256", resolveStateSigningKey())
    .update(encoded)
    .digest("base64url");
  const a = Buffer.from(providedSig, "utf8");
  const b = Buffer.from(expectedSig, "utf8");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    throw new Error("OAuth state signature verification failed (CSRF protection).");
  }
  const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as OAuthStatePayload;
  if (!parsed || parsed.userId !== expectedUserId) {
    throw new Error("OAuth callback session mismatch (wrong account / cross-user rejected).");
  }
  if (parsed.providerId !== expectedProviderId) {
    throw new Error("OAuth provider mismatch in callback.");
  }
  if (Date.now() - parsed.issuedAt > 15 * 60_000) {
    throw new Error("OAuth state expired (older than 15 minutes).");
  }
  return parsed;
}

export function resolveSafeAppOrigin(req: Request): string {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (configured && /^https?:\/\//i.test(configured)) {
    return configured.replace(/\/+$/, "");
  }
  const url = new URL(req.url);
  return `${url.protocol}//${url.host}`;
}

export function buildProviderAuthorizationUrl(options: {
  providerId: ConnectorProviderId;
  origin: string;
  stateToken: string;
  codeChallenge: string;
  requestedScopes?: string[];
}): string {
  const { providerId, origin, stateToken, codeChallenge, requestedScopes } = options;
  const def = getConnectorDefinition(providerId);
  if (!def || !def.implemented) {
    throw new Error(`Provider '${providerId}' does not support live OAuth.`);
  }
  const redirectUri = `${origin}/api/connectors/oauth/${providerId}/callback`;

  if (def.envRequirement === "google") {
    const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
    if (!clientId) throw new Error("GOOGLE_CLIENT_ID is not configured.");
    const scopes =
      requestedScopes && requestedScopes.length > 0
        ? requestedScopes
        : def.availablePermissions.filter((p) => p.defaultSelected).map((p) => p.scope);

    const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    url.searchParams.set("client_id", clientId);
    url.searchParams.set("redirect_uri", redirectUri);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("scope", Array.from(new Set(scopes)).join(" "));
    url.searchParams.set("access_type", "offline");
    url.searchParams.set("include_granted_scopes", "true");
    url.searchParams.set("prompt", "consent");
    url.searchParams.set("state", stateToken);
    url.searchParams.set("code_challenge", codeChallenge);
    url.searchParams.set("code_challenge_method", "S256");
    return url.toString();
  }

  if (def.envRequirement === "github") {
    const clientId = process.env.GITHUB_CLIENT_ID?.trim();
    if (!clientId) throw new Error("GITHUB_CLIENT_ID is not configured.");
    const scopes =
      requestedScopes && requestedScopes.length > 0
        ? requestedScopes
        : def.availablePermissions.filter((p) => p.defaultSelected).map((p) => p.scope);

    const url = new URL("https://github.com/login/oauth/authorize");
    url.searchParams.set("client_id", clientId);
    url.searchParams.set("redirect_uri", redirectUri);
    url.searchParams.set("scope", Array.from(new Set(scopes)).join(" "));
    url.searchParams.set("state", stateToken);
    return url.toString();
  }

  throw new Error(`Unsupported OAuth requirement for '${providerId}'.`);
}

export async function exchangeOAuthCodeForTokens(options: {
  providerId: ConnectorProviderId;
  code: string;
  codeVerifier: string;
  redirectUri: string;
}): Promise<{
  accessToken: string;
  refreshToken: string | null;
  tokenType: string;
  scope: string;
  expiresAt: string | null;
  accountEmail: string;
  accountName: string;
  accountAvatarUrl: string;
  externalAccountId: string;
}> {
  const { providerId, code, codeVerifier, redirectUri } = options;
  const def = getConnectorDefinition(providerId);
  if (!def) throw new Error("Unknown connector provider.");

  if (def.envRequirement === "google") {
    const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
    if (!clientId || !clientSecret) {
      throw new Error("Google OAuth client credentials are missing.");
    }
    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: "authorization_code",
        code_verifier: codeVerifier,
      }),
    });
    const tokenJson = (await tokenRes.json().catch(() => ({}))) as {
      access_token?: string;
      refresh_token?: string;
      token_type?: string;
      scope?: string;
      expires_in?: number;
      error_description?: string;
      error?: string;
    };
    if (!tokenRes.ok || !tokenJson.access_token) {
      throw new Error(
        redactSecrets(tokenJson.error_description || tokenJson.error || "Google OAuth token exchange failed.")
      );
    }

    const userRes = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
      headers: { Authorization: `Bearer ${tokenJson.access_token}` },
    });
    const userJson = (await userRes.json().catch(() => ({}))) as {
      sub?: string;
      email?: string;
      name?: string;
      picture?: string;
    };

    return {
      accessToken: tokenJson.access_token,
      refreshToken: tokenJson.refresh_token ?? null,
      tokenType: tokenJson.token_type || "Bearer",
      scope: tokenJson.scope || "",
      expiresAt: tokenJson.expires_in
        ? new Date(Date.now() + tokenJson.expires_in * 1000).toISOString()
        : null,
      accountEmail: userJson.email || "",
      accountName: userJson.name || userJson.email || "Google Account",
      accountAvatarUrl: userJson.picture || "",
      externalAccountId: userJson.sub || userJson.email || `google-${Date.now()}`,
    };
  }

  if (def.envRequirement === "github") {
    const clientId = process.env.GITHUB_CLIENT_ID?.trim();
    const clientSecret = process.env.GITHUB_CLIENT_SECRET?.trim();
    if (!clientId || !clientSecret) {
      throw new Error("GitHub OAuth credentials are missing.");
    }
    const tokenRes = await fetch("https://github.com/login/oauth/access_token", {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        client_id: clientId,
        client_secret: clientSecret,
        code,
        redirect_uri: redirectUri,
      }),
    });
    const tokenJson = (await tokenRes.json().catch(() => ({}))) as {
      access_token?: string;
      refresh_token?: string;
      token_type?: string;
      scope?: string;
      expires_in?: number;
      error_description?: string;
      error?: string;
    };
    if (!tokenRes.ok || !tokenJson.access_token) {
      throw new Error(
        redactSecrets(tokenJson.error_description || tokenJson.error || "GitHub OAuth token exchange failed.")
      );
    }

    const userRes = await fetch("https://api.github.com/user", {
      headers: {
        Authorization: `Bearer ${tokenJson.access_token}`,
        Accept: "application/vnd.github+json",
      },
    });
    const userJson = (await userRes.json().catch(() => ({}))) as {
      id?: number;
      login?: string;
      name?: string;
      email?: string;
      avatar_url?: string;
    };

    return {
      accessToken: tokenJson.access_token,
      refreshToken: tokenJson.refresh_token ?? null,
      tokenType: tokenJson.token_type || "Bearer",
      scope: tokenJson.scope || "",
      expiresAt: tokenJson.expires_in
        ? new Date(Date.now() + tokenJson.expires_in * 1000).toISOString()
        : null,
      accountEmail: userJson.email || (userJson.login ? `${userJson.login}@users.noreply.github.com` : ""),
      accountName: userJson.name || userJson.login || "GitHub Account",
      accountAvatarUrl: userJson.avatar_url || "",
      externalAccountId: String(userJson.id ?? userJson.login ?? Date.now()),
    };
  }

  throw new Error(`Unsupported OAuth token exchange for '${providerId}'.`);
}

export async function refreshAccessTokenIfNeeded(options: {
  connection: IntegrationConnection;
  credential: IntegrationCredentialRecord;
  onRefreshed: (nextCred: {
    encryptedAccessToken: string;
    expiresAt: string | null;
  }) => Promise<void>;
  onRevoked: (reason: string) => Promise<void>;
}): Promise<string> {
  const { connection, credential, onRefreshed, onRevoked } = options;
  const currentAccess = decryptSecret(credential.encrypted_access_token);
  const expiresMs = credential.expires_at ? new Date(credential.expires_at).getTime() : null;
  if (!expiresMs || expiresMs - Date.now() > 120_000) {
    return currentAccess;
  }

  if (!credential.encrypted_refresh_token) {
    return currentAccess;
  }
  const def = getConnectorDefinition(connection.provider_id);
  if (!def || def.envRequirement !== "google") {
    return currentAccess;
  }

  const refreshToken = decryptSecret(credential.encrypted_refresh_token);
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) {
    throw new Error("GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET required to refresh access token.");
  }

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    }),
  });
  const json = (await res.json().catch(() => ({}))) as {
    access_token?: string;
    expires_in?: number;
    error?: string;
    error_description?: string;
  };
  if (!res.ok || !json.access_token) {
    const errText = redactSecrets(json.error_description || json.error || "OAuth token revoked or expired.");
    await onRevoked(errText);
    throw new Error(errText);
  }

  const encryptedAccessToken = encryptSecret(json.access_token);
  const expiresAt = json.expires_in
    ? new Date(Date.now() + json.expires_in * 1000).toISOString()
    : null;
  await onRefreshed({ encryptedAccessToken, expiresAt });
  return json.access_token;
}

export async function revokeProviderTokens(
  connection: IntegrationConnection,
  credential: IntegrationCredentialRecord | null
): Promise<void> {
  if (!credential) return;
  const def = getConnectorDefinition(connection.provider_id);
  if (!def || def.envRequirement !== "google") return;
  try {
    const token = credential.encrypted_refresh_token
      ? decryptSecret(credential.encrypted_refresh_token)
      : decryptSecret(credential.encrypted_access_token);
    await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(token)}`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
    });
  } catch {
    // Always continue cleaning up local tokens cleanly even if remote revoke already expired
  }
}

export function verifyGitHubWebhookSignature(
  rawBody: string,
  signatureHeader: string | null,
  webhookSecret: string | undefined
): boolean {
  if (!signatureHeader || !webhookSecret) return false;
  const expected = `sha256=${crypto
    .createHmac("sha256", webhookSecret)
    .update(rawBody, "utf8")
    .digest("hex")}`;
  const a = Buffer.from(signatureHeader, "utf8");
  const b = Buffer.from(expected, "utf8");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
