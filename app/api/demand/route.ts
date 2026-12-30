// Store requests in the shared database (issues #39 and #40).
// GET → a store gets its own requests, the commercial team gets every store's.
// PUT → one change for one store. A store can only change its own: its store
//       comes from its login, never from what the browser sends.

import type { NextRequest } from "next/server";
import { changeDemand, getDemand } from "@/lib/db";
import { currentUser, db, dbEnabled, json, notAllowed, notSignedIn, off } from "@/lib/server";
import { parseDemandChange } from "@/lib/store-demand";

export function GET(request: NextRequest) {
  if (!dbEnabled) return off();
  const user = currentUser(request);
  if (!user) return notSignedIn();
  return json(getDemand(db(), user.role === "commercial" ? null : user.storeCode));
}

export async function PUT(request: NextRequest) {
  if (!dbEnabled) return off();
  const user = currentUser(request);
  if (!user) return notSignedIn();
  const body = (await request.json().catch(() => null)) as { store?: unknown; change?: unknown } | null;
  const store = typeof body?.store === "string" ? body.store.trim() : "";
  const change = parseDemandChange(body?.change);
  if (!store || store.length > 100 || !change) return json({ error: "The request is not valid." }, 400);
  if (user.role !== "commercial" && store !== user.storeCode) return notAllowed();
  changeDemand(db(), user.id, store, change);
  return json({ ok: true });
}
