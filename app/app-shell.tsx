"use client";

// Top bar and sign-in check for every page (issue #38).
// With the shared database on: signed-out people go to /login, store users only
// see /store, and the commercial team sees everything. Without it: no login.
// The API routes check every request themselves; this only sends people to the
// right page.

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useSyncExternalStore, type ReactNode } from "react";
import { sessionStore, sharedErrorStore, signOut, type Session } from "@/lib/shared";
import BrandPicker from "./brand-picker";

const LOADING: Session = { status: "loading" };

export function useSession(): Session {
  return useSyncExternalStore(sessionStore.subscribe, sessionStore.get, () => LOADING);
}

/** Where a person should be sent, or null when they may stay on this page. */
function redirectFor(session: Session, path: string): string | null {
  if (session.status === "off" || session.status === "loading") return null;
  if (session.status === "signed-out") return path === "/login" ? null : "/login";
  const role = session.user.role;
  if (path === "/login") return role === "store" ? "/store" : "/";
  if (role === "store" && !path.startsWith("/store")) return "/store";
  return null;
}

export default function AppShell({ children }: { children: ReactNode }) {
  const session = useSession();
  const error = useSyncExternalStore(sharedErrorStore.subscribe, sharedErrorStore.get, () => null);
  const path = usePathname();
  const router = useRouter();
  const target = redirectFor(session, path);

  useEffect(() => {
    if (target) router.replace(target);
  }, [target, router]);

  const user = session.status === "signed-in" ? session.user : null;
  const commercial = session.status === "off" || user?.role === "commercial";
  const link = "text-zinc-600 hover:text-violet-700";

  return (
    <>
      <nav className="border-b border-zinc-200 bg-white">
        <div className="mx-auto flex w-full max-w-7xl items-center gap-6 px-4 py-3 text-sm sm:px-6">
          <span className="font-semibold text-zinc-900">Supply Chain</span>
          {commercial && (
            <>
              <Link href="/overview" className={link}>Overview</Link>
              <Link href="/" className={link}>Vendors</Link>
              <Link href="/orders" className={link}>Open orders</Link>
              <Link href="/sell-through" className={link}>Sell-through</Link>
              <Link href="/items" className={link}>All items</Link>
              <Link href="/store-requests" className={link}>Store requests</Link>
            </>
          )}
          {(session.status === "off" || user) && <Link href="/store" className={link}>Store demand</Link>}
          {commercial && <Link href="/settings" className={link}>Settings</Link>}
          {commercial && <BrandPicker />}
          {user && (
            <span className={`flex items-center gap-3 text-zinc-500 ${commercial ? "" : "ml-auto"}`}>
              <span className="max-w-48 truncate">{user.email}</span>
              <button onClick={() => void signOut()} className="rounded-md border border-zinc-300 px-2 py-1 text-zinc-700 hover:bg-zinc-100">
                Sign out
              </button>
            </span>
          )}
        </div>
      </nav>
      {error && (
        <div className="border-b border-red-200 bg-red-50 px-4 py-2 text-center text-sm text-red-800">
          {error}{" "}
          <button onClick={() => sharedErrorStore.set(null)} className="underline">Dismiss</button>
        </div>
      )}
      {session.status === "loading" || target ? (
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 text-sm text-zinc-500 sm:px-6">Loading…</main>
      ) : (
        children
      )}
    </>
  );
}
