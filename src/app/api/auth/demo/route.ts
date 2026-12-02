import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import {
  DEMO_COOKIE_NAME,
  DEMO_SESSION_COOKIE_NAME,
  DEMO_SYNC_COOKIE_NAME,
} from "@/lib/auth/session";
import { resetDemoStore } from "@/lib/data/demo-store";
import { LIFEAI_SESSION_COOKIE } from "@/lib/security/crypto";

export async function POST(req: Request) {
  let reset = false;
  try {
    const body = (await req.json()) as { reset?: boolean };
    reset = Boolean(body?.reset);
  } catch {
    // empty body ok
  }

  const cookieStore = await cookies();
  let demoSid = cookieStore.get(DEMO_SESSION_COOKIE_NAME)?.value;
  if (!demoSid || reset) {
    demoSid = crypto.randomUUID();
  }

  if (reset) {
    resetDemoStore(demoSid);
    cookieStore.delete(DEMO_SYNC_COOKIE_NAME);
  }

  cookieStore.set(DEMO_COOKIE_NAME, "1", {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 7,
  });
  cookieStore.set(DEMO_SESSION_COOKIE_NAME, demoSid, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 7,
  });

  return NextResponse.json({ ok: true, demo: true, demoSessionId: demoSid });
}

export async function DELETE() {
  const cookieStore = await cookies();
  cookieStore.delete(DEMO_COOKIE_NAME);
  cookieStore.delete(DEMO_SESSION_COOKIE_NAME);
  cookieStore.delete(DEMO_SYNC_COOKIE_NAME);
  cookieStore.delete(LIFEAI_SESSION_COOKIE);
  return NextResponse.json({ ok: true, demo: false });
}
