// Who is signed in (issue #38). { mode: "browser" } when there is no shared database.

import type { NextRequest } from "next/server";
import { countUsers } from "@/lib/db";
import { currentUser, db, dbEnabled, json } from "@/lib/server";

export function GET(request: NextRequest) {
  // Read the cookie first, so this answer is never cached for everyone.
  const token = request.cookies.get("sid")?.value;
  if (!dbEnabled) return json({ mode: "browser", hasToken: Boolean(token) });
  const user = currentUser(request);
  return json({
    mode: "db",
    user: user && { email: user.email, role: user.role, storeCode: user.storeCode, name: user.name },
    noUsersYet: countUsers(db()) === 0,
  });
}
