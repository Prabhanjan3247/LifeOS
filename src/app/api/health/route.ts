import { ok } from "@/lib/api/http";
import { resolveConfiguredProvider } from "@/lib/ai/provider";
import { isSupabaseConfigured } from "@/lib/supabase/config";

export async function GET() {
  return ok({
    status: "healthy",
    timestamp: new Date().toISOString(),
    supabaseConfigured: isSupabaseConfigured(),
    aiProvider: resolveConfiguredProvider(),
  });
}
