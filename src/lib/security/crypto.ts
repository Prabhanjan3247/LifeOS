import crypto from "node:crypto";

const ALGORITHM = "aes-256-gcm";
const IV_BYTES = 12;
const KEY_BYTES = 32;
const PAYLOAD_VERSION = "v1";

export const LIFEAI_SESSION_COOKIE = "lifeos_ai_session_key";

const globalCryptoState = globalThis as typeof globalThis & {
  __lifeosDevEphemeralKey?: Buffer;
};

export function hasConfiguredEncryptionKey(): boolean {
  return Boolean(process.env.LIFEAI_ENCRYPTION_KEY && process.env.LIFEAI_ENCRYPTION_KEY.trim().length >= 16);
}

/**
 * Derive a 256-bit symmetric key from `LIFEAI_ENCRYPTION_KEY`.
 * In non-production dev/test runs where no key is provided, falls back to a per-process CSPRNG key
 * (never a hardcoded literal). In production, requires `LIFEAI_ENCRYPTION_KEY` to be configured.
 */
function resolveMasterKey(allowDevEphemeral = true): Buffer {
  const raw = process.env.LIFEAI_ENCRYPTION_KEY?.trim();
  if (raw) {
    if (/^[0-9a-fA-F]{64}$/.test(raw)) {
      return Buffer.from(raw, "hex");
    }
    try {
      const maybeB64 = Buffer.from(raw, "base64");
      if (maybeB64.length === KEY_BYTES && maybeB64.toString("base64").replace(/=+$/, "") === raw.replace(/=+$/, "")) {
        return maybeB64;
      }
    } catch {
      // Fall through to SHA-256 key derivation from passphrase.
    }
    return crypto.createHash("sha256").update(raw, "utf8").digest();
  }

  if (process.env.NODE_ENV === "production" || !allowDevEphemeral) {
    throw new Error(
      "LIFEAI_ENCRYPTION_KEY is not configured. Add a 32-byte encryption secret to Vercel environment variables before storing encrypted API keys."
    );
  }

  if (!globalCryptoState.__lifeosDevEphemeralKey) {
    globalCryptoState.__lifeosDevEphemeralKey = crypto.randomBytes(KEY_BYTES);
  }
  return globalCryptoState.__lifeosDevEphemeralKey;
}

/**
 * Encrypts a sensitive string using AES-256-GCM with a unique random 96-bit IV per payload.
 * Format: v1:<iv_base64>:<auth_tag_base64>:<ciphertext_base64>
 */
export function encryptSecret(plaintext: string): string {
  if (!plaintext) {
    throw new Error("Cannot encrypt an empty secret.");
  }
  const key = resolveMasterKey(process.env.NODE_ENV !== "production");
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${PAYLOAD_VERSION}:${iv.toString("base64")}:${tag.toString("base64")}:${encrypted.toString("base64")}`;
}

/**
 * Decrypts a payload previously produced by `encryptSecret`. Throws on tampering or wrong key.
 */
export function decryptSecret(payload: string): string {
  const parts = payload.split(":");
  if (parts.length !== 4 || parts[0] !== PAYLOAD_VERSION) {
    throw new Error("Malformed encrypted secret payload.");
  }
  const [, ivB64, tagB64, dataB64] = parts;
  const key = resolveMasterKey(process.env.NODE_ENV !== "production");
  const iv = Buffer.from(ivB64, "base64");
  const tag = Buffer.from(tagB64, "base64");
  const encrypted = Buffer.from(dataB64, "base64");

  if (iv.length !== IV_BYTES || tag.length !== 16) {
    throw new Error("Invalid AES-GCM metadata.");
  }

  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
  return decrypted.toString("utf8");
}

export function extractKeyLast4(secret: string | null | undefined): string | null {
  const clean = (secret || "").trim();
  if (clean.length < 4) return null;
  return clean.slice(-4);
}

export function maskKeyLast4(last4: string | null | undefined): string | null {
  if (!last4) return null;
  return `••••${last4}`;
}

/**
 * Redact common API key patterns from error messages or diagnostic strings.
 */
export function redactSecrets(input: string): string {
  return input
    .replace(/AIza[0-9A-Za-z\-_]{12,}/g, "AIza••••[REDACTED]")
    .replace(/ya29\.[0-9A-Za-z\-_.]{12,}/g, "ya29.••••[REDACTED]")
    .replace(/1\/\/[0-9A-Za-z\-_.]{12,}/g, "1//••••[REDACTED]")
    .replace(/gh[pousr]_[0-9A-Za-z_]{12,}/g, "gh_••••[REDACTED]")
    .replace(/github_pat_[0-9A-Za-z_]{12,}/g, "github_pat_••••[REDACTED]")
    .replace(/sk-[0-9A-Za-z\-_]{12,}/g, "sk-••••[REDACTED]")
    .replace(/Bearer\s+[0-9A-Za-z\-._~+/]+=*/gi, "Bearer [REDACTED]");
}
