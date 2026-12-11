// The uploaded data (issue #38).
// GET ?kind=full  → commercial only (costs, GP, vendors)
// GET ?kind=store → any signed-in user (no costs)
// PUT             → commercial only: replaces both copies (the store copy is built here)

import type { NextRequest } from "next/server";
import { getDataset, saveDatasets } from "@/lib/db";
import { checkUpload } from "@/lib/stores";
import { currentUser, db, dbEnabled, json, notAllowed, notSignedIn, off } from "@/lib/server";

export function GET(request: NextRequest) {
  if (!dbEnabled) return off();
  const user = currentUser(request);
  if (!user) return notSignedIn();
  const kind = request.nextUrl.searchParams.get("kind") === "store" ? "store" : "full";
  if (kind === "full" && user.role !== "commercial") return notAllowed();
  return json(getDataset(db(), kind));
}

export async function PUT(request: NextRequest) {
  if (!dbEnabled) return off();
  const user = currentUser(request);
  if (!user) return notSignedIn();
  if (user.role !== "commercial") return notAllowed();
  const body = (await request.json().catch(() => null)) as
    | { label?: unknown; uploadDate?: unknown; full?: unknown; stores?: unknown }
    | null;
  if (!body || typeof body.label !== "string" || typeof body.uploadDate !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(body.uploadDate)) {
    return json({ error: "The upload is incomplete." }, 400);
  }
  // The store copy (no costs, values, GP or vendors) is built here, never taken from the browser.
  const checked = checkUpload(body.full, body.stores);
  if (!checked) return json({ error: "The upload is not in the expected shape." }, 400);
  saveDatasets(db(), user.id, body.label, body.uploadDate, checked.full, checked.store);
  return json({ ok: true });
}
