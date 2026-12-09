import { env } from "cloudflare:workers";
import { NextResponse } from "next/server";

export function middleware() {
  const response = NextResponse.next();
  let ancestor = "'none'";
  try {
    const url = new URL(env.PLATFORM_ORIGIN);
    if (url.protocol === "https:" && url.origin === env.PLATFORM_ORIGIN) ancestor = url.origin;
  } catch { /* An unconfigured template can be opened directly but cannot be framed. */ }
  response.headers.set("Content-Security-Policy", `frame-ancestors ${ancestor}`);
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("X-Content-Type-Options", "nosniff");
  return response;
}
export const config = { matcher: ["/((?!_next/static|favicon.ico).*)"] };
