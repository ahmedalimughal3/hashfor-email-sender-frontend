// 1. Login: when APP_PASSWORD is set, every request needs HTTP Basic auth (any username, that password).
//    On Vercel the app refuses to serve anything without APP_PASSWORD: anyone who opened it could
//    otherwise send email from your mailbox.
// 2. /api/* is forwarded to the backend (BACKEND_URL) with the shared secret API_SECRET, so the browser
//    only ever talks to this frontend and never sees the secret.
import crypto from "node:crypto";
import { NextResponse } from "next/server";

const same = (a, b) =>
  crypto.timingSafeEqual(crypto.createHash("sha256").update(String(a)).digest(), crypto.createHash("sha256").update(String(b)).digest());

const plain = (text, status, headers = {}) => new NextResponse(text, { status, headers: { "Content-Type": "text/plain; charset=utf-8", ...headers } });

export function proxy(request) {
  const password = process.env.APP_PASSWORD || "";
  if (!password && process.env.VERCEL) return plain("Set APP_PASSWORD in this project's environment variables, then redeploy.", 500);
  if (password) {
    const [scheme, encoded] = String(request.headers.get("authorization") || "").split(" ");
    const pass = scheme === "Basic" && encoded ? Buffer.from(encoded, "base64").toString().split(":").slice(1).join(":") : null;
    if (pass === null || !same(pass, password)) {
      return plain("Login required", 401, { "WWW-Authenticate": 'Basic realm="Hashfor Email Sender", charset="UTF-8"' });
    }
  }

  const { pathname, search } = request.nextUrl;
  if (pathname === "/api" || pathname.startsWith("/api/")) {
    const backend = process.env.BACKEND_URL || (process.env.VERCEL ? "" : "http://127.0.0.1:3001");
    if (!backend) return NextResponse.json({ error: "Set BACKEND_URL in the frontend project's environment variables." }, { status: 500 });
    const headers = new Headers(request.headers);
    headers.delete("authorization"); // the app password stays here
    headers.delete("cookie");
    if (process.env.API_SECRET) headers.set("x-api-key", process.env.API_SECRET);
    return NextResponse.rewrite(new URL(pathname + search, backend), { request: { headers } });
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
