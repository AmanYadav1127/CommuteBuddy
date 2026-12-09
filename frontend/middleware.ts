import { NextResponse, type NextRequest } from "next/server";

const PROTECTED_PREFIXES = [
  "/dashboard",
  "/planner",
  "/matches",
  "/best-time",
  "/log-commute",
  "/map",
  "/requests",
  "/model-report",
  "/profile",
  "/future",
  "/admin",
];

const AUTH_GUEST_ONLY_PATHS = new Set([
  "/login",
  "/signup",
  "/forgot-password",
  "/reset-password",
]);

function decodeJwtPayload(token: string): { sub?: string; role?: string; exp?: number } | null {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
    const json = atob(padded);
    return JSON.parse(json) as { sub?: string; role?: string; exp?: number };
  } catch {
    return null;
  }
}

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const accessCookie = request.cookies.get("cb_access")?.value;
  const payload = accessCookie ? decodeJwtPayload(accessCookie) : null;
  const isTokenValid =
    !!payload?.sub &&
    (typeof payload.exp !== "number" || payload.exp * 1000 > Date.now());

  const isAdminLogin = pathname === "/admin/login";
  const isProtected =
    !isAdminLogin &&
    PROTECTED_PREFIXES.some(
      (prefix) => pathname === prefix || pathname.startsWith(prefix + "/")
    );

  if (isAdminLogin) {
    if (isTokenValid && payload?.role === "admin") {
      return NextResponse.redirect(new URL("/admin", request.url));
    }
    return NextResponse.next();
  }

  if (isProtected && !isTokenValid) {
    const loginPath =
      pathname === "/admin" || pathname.startsWith("/admin/")
        ? "/admin/login"
        : "/login";
    const loginUrl = new URL(loginPath, request.url);
    loginUrl.searchParams.set("next", pathname);
    return NextResponse.redirect(loginUrl);
  }

  if (pathname === "/admin" || pathname.startsWith("/admin/")) {
    if (!isTokenValid || payload?.role !== "admin") {
      return NextResponse.redirect(new URL("/admin/login", request.url));
    }
  }

  if (AUTH_GUEST_ONLY_PATHS.has(pathname) && isTokenValid) {
    return NextResponse.redirect(
      new URL(payload?.role === "admin" ? "/admin" : "/dashboard", request.url)
    );
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/dashboard/:path*",
    "/planner/:path*",
    "/matches/:path*",
    "/best-time/:path*",
    "/log-commute/:path*",
    "/map/:path*",
    "/requests/:path*",
    "/model-report/:path*",
    "/profile/:path*",
    "/future/:path*",
    "/admin/:path*",
    "/login",
    "/signup",
    "/forgot-password",
    "/reset-password",
  ],
};
