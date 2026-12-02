import { cookies } from "next/headers";
import { ApiError } from "@/lib/api/http";
import {
  DEMO_COOKIE_NAME,
  DEMO_SESSION_COOKIE_NAME,
  DEMO_SYNC_COOKIE_NAME,
  DEMO_USER_ID,
} from "@/lib/auth/constants";
import {
  demoStoreAls,
  type DemoStoreState,
  getDemoBaseline,
  getDemoSessionStore,
  getDemoStore,
  setDemoSessionSyncCookie,
} from "@/lib/data/demo-store";
import {
  decodeAndApplyDemoSyncDelta,
  encodeDemoSyncDelta,
} from "@/lib/data/demo-sync";
import { checkRateLimit } from "@/lib/security/sanitize";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export { DEMO_COOKIE_NAME, DEMO_SESSION_COOKIE_NAME, DEMO_SYNC_COOKIE_NAME, DEMO_USER_ID };

export interface AuthContext {
  userId: string;
  email: string;
  isDemo: boolean;
  demoSessionId?: string;
  demoStore?: DemoStoreState;
  supabase: Awaited<ReturnType<typeof createSupabaseServerClient>> | null;
}

export async function getOptionalAuthContext(): Promise<AuthContext | null> {
  if (isSupabaseConfigured()) {
    try {
      const supabase = await createSupabaseServerClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (user) {
        return {
          userId: user.id,
          email: user.email ?? "",
          isDemo: false,
          supabase,
        };
      }
    } catch {
      // Fall through to check explicit demo cookie
    }
  }

  const cookieStore = await cookies();
  if (cookieStore.get(DEMO_COOKIE_NAME)?.value === "1") {
    const demoSid = cookieStore.get(DEMO_SESSION_COOKIE_NAME)?.value || "default";
    const syncCookie = cookieStore.get(DEMO_SYNC_COOKIE_NAME)?.value || "";
    const store = getDemoSessionStore(
      demoSid,
      syncCookie,
      decodeAndApplyDemoSyncDelta
    );
    demoStoreAls.enterWith(store);
    return {
      userId: DEMO_USER_ID,
      email: "demo@lifeos.local",
      isDemo: true,
      demoSessionId: demoSid,
      demoStore: store,
      supabase: null,
    };
  }

  return null;
}

export async function requireAuthContext(rateLimitBucket?: string): Promise<AuthContext> {
  const ctx = await getOptionalAuthContext();
  if (!ctx) {
    throw new ApiError(401, "UNAUTHORIZED", "Authentication required.");
  }

  if (rateLimitBucket) {
    const rl = checkRateLimit(`${rateLimitBucket}:${ctx.userId}`, 120, 60_000);
    if (!rl.allowed) {
      throw new ApiError(429, "RATE_LIMITED", "Too many requests. Please slow down.");
    }
  }

  return ctx;
}

/**
 * Persists demo workspace delta (imported courses, expanded weekly rules, snapshots, marks &
 * cancelled class exceptions) into a compact compressed HTTP-only cookie so every serverless
 * Lambda container and browser reload serves the exact same authoritative demo state.
 */
export async function persistDemoSyncCookie(ctx: AuthContext): Promise<void> {
  if (!ctx.isDemo) return;
  try {
    const store = getDemoStore(ctx);
    const baseline = getDemoBaseline();
    const encoded = encodeDemoSyncDelta(store, baseline);
    const cookieStore = await cookies();
    const sid = ctx.demoSessionId || cookieStore.get(DEMO_SESSION_COOKIE_NAME)?.value || "default";
    setDemoSessionSyncCookie(sid, encoded);
    if (encoded) {
      cookieStore.set(DEMO_SYNC_COOKIE_NAME, encoded, {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        maxAge: 60 * 60 * 24 * 7,
      });
    } else {
      cookieStore.delete(DEMO_SYNC_COOKIE_NAME);
    }
  } catch {
    // Ignore outside request/response cookie contexts
  }
}
