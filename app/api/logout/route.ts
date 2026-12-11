// Sign out (issue #38): ends the session and clears the cookie.

import type { NextRequest } from "next/server";
import { signOut } from "@/lib/db";
import { db, dbEnabled, json, off, SESSION_COOKIE } from "@/lib/server";

export function POST(request: NextRequest) {
  if (!dbEnabled) return off();
  signOut(db(), request.cookies.get(SESSION_COOKIE)?.value);
  const res = json({ ok: true });
  res.headers.append("Set-Cookie", `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
  return res;
}
