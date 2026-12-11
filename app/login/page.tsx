"use client";

import { useState } from "react";
import { sharedEnabled, signIn } from "@/lib/shared";
import { useSession } from "../app-shell";

/** Email + password login (issue #38). People are added with `npm run add-user`. */
export default function LoginPage() {
  const session = useSession();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!sharedEnabled) {
    return (
      <main className="mx-auto w-full max-w-sm flex-1 px-4 py-12 text-sm text-zinc-600">
        Login is not set up here: this copy of the app keeps its data in this browser only.
      </main>
    );
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!email.trim() || !password) {
      setError("Enter your email and password.");
      return;
    }
    setBusy(true);
    setError(null);
    const failed = await signIn(email.trim(), password);
    if (failed) {
      setError(failed);
      setBusy(false);
      return;
    }
    // A full reload on purpose: every page then loads the data this person may see.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.href = "/";
  }

  return (
    <main className="mx-auto w-full max-w-sm flex-1 px-4 py-12">
      <h1 className="mb-6 text-xl font-semibold text-zinc-900">Sign in</h1>
      {session.status === "signed-out" && session.noUsersYet && (
        <p className="mb-4 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">
          No one can sign in yet. Add the first person in a terminal: <code>npm run add-user</code>
        </p>
      )}
      <form onSubmit={submit} className="flex flex-col gap-4 text-sm">
        <label className="flex flex-col gap-1 text-zinc-700">
          Email
          <input
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              setError(null);
            }}
            className="rounded-md border border-zinc-300 px-3 py-2"
            placeholder="name@company.com"
          />
        </label>
        <label className="flex flex-col gap-1 text-zinc-700">
          Password
          <input
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => {
              setPassword(e.target.value);
              setError(null);
            }}
            className="rounded-md border border-zinc-300 px-3 py-2"
          />
        </label>
        {error && <p className="text-red-700">{error}</p>}
        <button
          type="submit"
          disabled={busy}
          className="rounded-md bg-violet-700 px-4 py-2 font-medium text-white hover:bg-violet-800 disabled:opacity-60"
        >
          {busy ? "Signing in…" : "Sign in"}
        </button>
        <p className="text-zinc-500">No account? Ask the commercial team to create one for you.</p>
      </form>
    </main>
  );
}
