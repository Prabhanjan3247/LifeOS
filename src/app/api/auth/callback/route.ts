import { NextResponse } from "next/server";
import { sanitizeRedirectPath } from "@/lib/security/redirect";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  const type = searchParams.get("type");
  const errorDesc = searchParams.get("error_description") || searchParams.get("error");
  const safeNext = sanitizeRedirectPath(searchParams.get("next"), "/dashboard");

  const forwardedHost = request.headers.get("x-forwarded-host");
  const isLocal = process.env.NODE_ENV === "development";
  const redirectOrigin = !isLocal && forwardedHost ? `https://${forwardedHost}` : origin;

  if (code && isSupabaseConfigured()) {
    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      if (type === "recovery") {
        return NextResponse.redirect(`${redirectOrigin}/login?mode=update-password`);
      }
      return NextResponse.redirect(`${redirectOrigin}${safeNext}`);
    }
  }

  const errParam = errorDesc ? `&message=${encodeURIComponent(errorDesc)}` : "";
  return NextResponse.redirect(
    `${redirectOrigin}/login?error=auth_callback_failed${errParam}`
  );
}
