// The uploaded data (issue #38).
// GET ?kind=full  → commercial only (costs, GP, vendors)
// GET ?kind=store → store logins: their own view (no costs, no other store's figures)
// PUT             → commercial only: replaces both copies (the store copy is built here)

import type { NextRequest } from "next/server";
import { getDataset, getShared, saveDatasets } from "@/lib/db";
import { parseSettings } from "@/lib/settings";
import { checkUpload, makeStoreView, type FullData } from "@/lib/stores";

/** The real file is about 2 MB once packed; this leaves plenty of room. */
const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;
import { currentUser, db, dbEnabled, json, notAllowed, notSignedIn, off } from "@/lib/server";

export function GET(request: NextRequest) {
  if (!dbEnabled) return off();
  const user = currentUser(request);
  if (!user) return notSignedIn();
  const kind = request.nextUrl.searchParams.get("kind") === "store" ? "store" : "full";
  if (kind === "full" && user.role !== "commercial") return notAllowed();
  if (user.role === "store") {
    // Built from the full file here, so nothing else ever leaves the server.
    const full = getDataset(db(), "full");
    if (!full || !user.storeCode) return json(null);
    const settings = parseSettings(getShared(db(), "planning:settings"));
    return json({ ...full, payload: makeStoreView(full.payload as FullData, user.storeCode, settings) });
  }
  return json(getDataset(db(), kind));
}

export async function PUT(request: NextRequest) {
  if (!dbEnabled) return off();
  const user = currentUser(request);
  if (!user) return notSignedIn();
  if (user.role !== "commercial") return notAllowed();
  if (Number(request.headers.get("content-length") ?? 0) > MAX_UPLOAD_BYTES) {
    return json({ error: "The upload is too large." }, 413);
  }
  const body = (await request.json().catch(() => null)) as
    | { label?: unknown; uploadDate?: unknown; full?: unknown; stores?: unknown }
    | null;
  if (!body || typeof body.label !== "string" || typeof body.uploadDate !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(body.uploadDate)) {
    return json({ error: "The upload is incomplete." }, 400);
  }
  // The store copy (no costs, values, GP or vendors) is built here, never taken from the browser.
  const checked = checkUpload(body.full, body.stores);
  if ("error" in checked) return json({ error: checked.error }, 400);
  saveDatasets(db(), user.id, body.label, body.uploadDate, checked.full, checked.store);
  return json({ ok: true });
}
