import { cookies } from "next/headers";
import { ApiError } from "@/lib/api/http";
import { checkRateLimit } from "@/lib/security/sanitize";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const DEMO_COOKIE_NAME = "lifeos_demo_mode";
export const DEMO_USER_ID = "00000000-0000-4000-8000-000000000001";

export interface AuthContext {
  userId: string;
  email: string;
  isDemo: boolean;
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
    return {
      userId: DEMO_USER_ID,
      email: "demo@lifeos.local",
      isDemo: true,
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
