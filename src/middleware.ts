import { NextResponse, type NextRequest } from "next/server";

export function middleware(request: NextRequest) {
  const requestHeaders = new Headers(request.headers);
  const fullPath = `${request.nextUrl.pathname}${request.nextUrl.search}`;
  requestHeaders.set("x-current-path", fullPath);
  return NextResponse.next({
    request: {
      headers: requestHeaders,
    },
  });
}

export const config = {
  matcher: [
    "/dashboard/:path*",
    "/finance/:path*",
    "/time/:path*",
    "/academics/:path*",
    "/career/:path*",
    "/vault/:path*",
    "/habits/:path*",
    "/brain/:path*",
    "/capture/:path*",
    "/ai/:path*",
    "/timeline/:path*",
    "/settings/:path*",
    "/onboarding/:path*",
  ],
};
