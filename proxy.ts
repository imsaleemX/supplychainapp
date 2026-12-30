// Runs before every request, also for files in public/, which need no login.
// public/demo holds the owner's real Excel file (costs included) on their own
// computer: with logins on, nobody may download it. The address is decoded
// first, so "%64emo" can't get around the check.

import { NextResponse, type NextRequest } from "next/server";

function isDemoFile(pathname: string): boolean {
  try {
    return decodeURIComponent(pathname).toLowerCase().split(/[\\/]+/).includes("demo");
  } catch {
    return true; // An address that can't be read is refused.
  }
}

export function proxy(request: NextRequest) {
  if (process.env.NEXT_PUBLIC_SHARED_DB === "1" && isDemoFile(request.nextUrl.pathname)) {
    return new NextResponse("Not found", { status: 404 });
  }
  return NextResponse.next();
}

// Not for the app's own API: it checks logins itself, and uploads can be large.
export const config = { matcher: "/((?!api/).*)" };
