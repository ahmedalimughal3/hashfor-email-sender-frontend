// /api/* is forwarded to the backend (BACKEND_URL) with the shared secret API_SECRET, so the browser
// only ever talks to this frontend and never sees the secret.
import { NextResponse } from "next/server";

export function proxy(request) {
  const { pathname, search } = request.nextUrl;
  if (pathname === "/api" || pathname.startsWith("/api/")) {
    let backend = process.env.BACKEND_URL || "https://hashfor-email-sender-backend-sigma.vercel.app";
    if (!/^https?:\/\//i.test(backend)) backend = "https://" + backend; // "my-api.up.railway.app" works too
    let target;
    try {
      target = new URL(pathname + search, backend);
    } catch {
      return NextResponse.json({ error: `BACKEND_URL is not a valid address: "${process.env.BACKEND_URL}"` }, { status: 500 });
    }
    if (!process.env.API_SECRET && process.env.VERCEL) {
      return NextResponse.json({ error: "Set API_SECRET in the frontend project's environment variables (same value as the backend), then redeploy." }, { status: 500 });
    }
    const headers = new Headers(request.headers);
    headers.delete("authorization");
    headers.delete("cookie");
    headers.delete("host");
    if (process.env.API_SECRET) headers.set("x-api-key", process.env.API_SECRET);
    return NextResponse.rewrite(target, { request: { headers } });
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
