// Sign in with email and password (issue #38). Sets an httpOnly session cookie.

import type { NextRequest } from "next/server";
import { signIn } from "@/lib/db";
import { db, dbEnabled, json, off, SESSION_COOKIE } from "@/lib/server";

export async function POST(request: NextRequest) {
  if (!dbEnabled) return off();
  const body = (await request.json().catch(() => null)) as { email?: unknown; password?: unknown } | null;
  const email = typeof body?.email === "string" ? body.email : "";
  const password = typeof body?.password === "string" ? body.password : "";
  const token = email && password ? signIn(db(), email, password) : null;
  if (!token) return json({ error: "Wrong email or password." }, 401);
  const res = json({ ok: true });
  res.headers.append(
    "Set-Cookie",
    `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${30 * 86400}${request.nextUrl.protocol === "https:" ? "; Secure" : ""}`,
  );
  return res;
}
