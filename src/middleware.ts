import { NextResponse, type NextRequest } from "next/server";
import {
  canAccessAdmin,
  canAccessClientApp,
  SESSION_COOKIE_NAME,
} from "@/lib/auth/session";
import { verifySessionToken } from "@/lib/auth/session-signing";

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  let session = await verifySessionToken(token);

  if (
    session &&
    process.env.NEXT_PUBLIC_DATA_PROVIDER === "firebase" &&
    (session.mode !== "firebase" || !request.cookies.get("cl_fb_session")?.value)
  ) {
    session = null;
  }

  if (pathname.startsWith("/admin")) {
    if (!session) {
      const loginUrl = new URL("/login", request.url);
      loginUrl.searchParams.set("next", pathname);
      return NextResponse.redirect(loginUrl);
    }
    if (!canAccessAdmin(session.role)) {
      const target = canAccessClientApp(session)
        ? "/app"
        : "/subscription-blocked";
      return NextResponse.redirect(new URL(target, request.url));
    }
  }

  if (pathname.startsWith("/app")) {
    if (!session) {
      const loginUrl = new URL("/login", request.url);
      loginUrl.searchParams.set("next", pathname);
      return NextResponse.redirect(loginUrl);
    }
    if (session.role === "super_admin") {
      return NextResponse.redirect(new URL("/admin", request.url));
    }
    if (!canAccessClientApp(session)) {
      return NextResponse.redirect(
        new URL("/subscription-blocked", request.url)
      );
    }
  }

  if (pathname === "/login" && session) {
    if (canAccessAdmin(session.role)) {
      return NextResponse.redirect(new URL("/admin", request.url));
    }
    if (canAccessClientApp(session)) {
      return NextResponse.redirect(new URL("/app", request.url));
    }
    return NextResponse.redirect(new URL("/subscription-blocked", request.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/admin/:path*", "/app/:path*", "/login"],
};
