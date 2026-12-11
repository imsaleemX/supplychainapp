// Settings, open orders and order drafts shared by the commercial team (issue #38).

import type { NextRequest } from "next/server";
import { getShared, isSharedKey, putShared } from "@/lib/db";
import { currentUser, db, dbEnabled, json, notAllowed, notSignedIn, off } from "@/lib/server";

type Ctx = { params: Promise<{ key: string }> };

async function check(request: NextRequest, ctx: Ctx) {
  if (!dbEnabled) return { error: off() };
  const user = currentUser(request);
  if (!user) return { error: notSignedIn() };
  if (user.role !== "commercial") return { error: notAllowed() };
  const { key } = await ctx.params;
  if (!isSharedKey(key)) return { error: json({ error: "Unknown key." }, 404) };
  return { user, key };
}

export async function GET(request: NextRequest, ctx: Ctx) {
  const c = await check(request, ctx);
  if ("error" in c) return c.error;
  return json({ value: getShared(db(), c.key) });
}

export async function PUT(request: NextRequest, ctx: Ctx) {
  const c = await check(request, ctx);
  if ("error" in c) return c.error;
  const body = (await request.json().catch(() => null)) as { value?: unknown } | null;
  if (!body || body.value === undefined) return json({ error: "No value." }, 400);
  putShared(db(), c.user.id, c.key, body.value);
  return json({ ok: true });
}
