import crypto from "node:crypto";
import { ApiError, handleApiError, ok } from "@/lib/api/http";
import { verifyGitHubWebhookSignature } from "@/lib/connectors/oauth";

export async function POST(req: Request) {
  try {
    const rawBody = await req.text();
    const githubSig = req.headers.get("x-hub-signature-256");
    const googleChannelToken = req.headers.get("x-goog-channel-token");

    if (githubSig !== null) {
      const secret = process.env.GITHUB_WEBHOOK_SECRET?.trim();
      if (!secret) {
        throw new ApiError(
          503,
          "WEBHOOK_SECRET_MISSING",
          "GITHUB_WEBHOOK_SECRET is not configured."
        );
      }
      if (!verifyGitHubWebhookSignature(rawBody, githubSig, secret)) {
        throw new ApiError(401, "INVALID_WEBHOOK_SIGNATURE", "GitHub signature verification failed.");
      }
      const event = req.headers.get("x-github-event") || "unknown";
      return ok({ verified: true, provider: "github", event });
    }

    if (googleChannelToken !== null) {
      const expected = process.env.GOOGLE_WEBHOOK_TOKEN?.trim();
      if (!expected) {
        throw new ApiError(
          503,
          "WEBHOOK_SECRET_MISSING",
          "GOOGLE_WEBHOOK_TOKEN is not configured."
        );
      }
      const a = Buffer.from(googleChannelToken, "utf8");
      const b = Buffer.from(expected, "utf8");
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        throw new ApiError(401, "INVALID_WEBHOOK_TOKEN", "Google channel token verification failed.");
      }
      const resourceState = req.headers.get("x-goog-resource-state") || "sync";
      return ok({ verified: true, provider: "google", resourceState });
    }

    throw new ApiError(401, "MISSING_WEBHOOK_SIGNATURE", "Webhook signature or verification token missing.");
  } catch (err) {
    return handleApiError(err);
  }
}
