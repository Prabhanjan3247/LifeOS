import { redactSecrets } from "@/lib/security/crypto";

export class ConnectorHttpError extends Error {
  status: number;
  retryable: boolean;
  rateLimitRemaining?: number;
  rateLimitReset?: string;

  constructor(
    message: string,
    status: number,
    options?: {
      retryable?: boolean;
      rateLimitRemaining?: number;
      rateLimitReset?: string;
    }
  ) {
    super(redactSecrets(message));
    this.name = "ConnectorHttpError";
    this.status = status;
    this.retryable = Boolean(options?.retryable);
    this.rateLimitRemaining = options?.rateLimitRemaining;
    this.rateLimitReset = options?.rateLimitReset;
  }
}

export interface ConnectorFetchOptions extends RequestInit {
  timeoutMs?: number;
  maxRetries?: number;
  baseBackoffMs?: number;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function connectorFetchJson<T>(
  url: string,
  options: ConnectorFetchOptions = {}
): Promise<{
  data: T;
  headers: Headers;
  status: number;
}> {
  const {
    timeoutMs = 12_000,
    maxRetries = 2,
    baseBackoffMs = 350,
    ...fetchInit
  } = options;

  let attempt = 0;
  while (true) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const res = await fetch(url, {
        ...fetchInit,
        signal: fetchInit.signal ?? controller.signal,
      });

      const rateLimitRemainingHeader = res.headers.get("x-ratelimit-remaining");
      const rateLimitRemaining =
        rateLimitRemainingHeader !== null && /^\d+$/.test(rateLimitRemainingHeader)
          ? Number(rateLimitRemainingHeader)
          : undefined;
      const rateLimitReset = res.headers.get("x-ratelimit-reset") ?? undefined;

      if (res.status === 429 || res.status === 503) {
        if (attempt < maxRetries) {
          const retryAfterSec = Number(res.headers.get("retry-after") ?? "0");
          const delayMs =
            Number.isFinite(retryAfterSec) && retryAfterSec > 0 && retryAfterSec <= 5
              ? retryAfterSec * 1000
              : baseBackoffMs * Math.pow(2, attempt);
          attempt += 1;
          await sleep(delayMs);
          continue;
        }
        const errText = await res.text().catch(() => res.statusText);
        throw new ConnectorHttpError(
          `Provider rate-limited or unavailable (${res.status}): ${errText.slice(0, 220)}`,
          res.status,
          { retryable: true, rateLimitRemaining, rateLimitReset }
        );
      }

      if (!res.ok) {
        const errText = await res.text().catch(() => res.statusText);
        throw new ConnectorHttpError(
          `Provider request failed (${res.status}): ${errText.slice(0, 260)}`,
          res.status,
          { retryable: res.status >= 500, rateLimitRemaining, rateLimitReset }
        );
      }

      if (res.status === 204) {
        return { data: {} as T, headers: res.headers, status: res.status };
      }

      const contentType = res.headers.get("content-type") ?? "";
      if (contentType.includes("application/json")) {
        const data = (await res.json()) as T;
        return { data, headers: res.headers, status: res.status };
      }
      const text = await res.text();
      return { data: text as unknown as T, headers: res.headers, status: res.status };
    } catch (err) {
      if (err instanceof ConnectorHttpError) throw err;
      const isAbort = err instanceof Error && err.name === "AbortError";
      if (attempt < maxRetries) {
        attempt += 1;
        await sleep(baseBackoffMs * Math.pow(2, attempt - 1));
        continue;
      }
      throw new ConnectorHttpError(
        isAbort
          ? "Connector upstream request timed out"
          : err instanceof Error
            ? err.message
            : "Network error communicating with connector provider",
        502,
        { retryable: true }
      );
    } finally {
      clearTimeout(timer);
    }
  }
}
