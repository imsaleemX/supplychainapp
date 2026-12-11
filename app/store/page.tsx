"use client";

// Store demand page. Issue #38 only shows who is signed in and that the
// shared store data arrives; the demand panel itself is issue #39.

import { useEffect, useState } from "react";
import { loadDataset, sharedEnabled } from "@/lib/shared";
import type { StoreCopy } from "@/lib/stores";
import { useSession } from "../app-shell";

type Loaded = { label: string; uploadDate: string; data: StoreCopy } | null | "loading";

export default function StorePage() {
  const session = useSession();
  const [copy, setCopy] = useState<Loaded>("loading");
  const [chosen, setChosen] = useState("");

  const signedIn = session.status === "signed-in";
  useEffect(() => {
    if (!signedIn) return;
    let live = true;
    void loadDataset<StoreCopy>("store").then((d) => {
      if (live) setCopy(d ? { label: d.label, uploadDate: d.uploadDate, data: d.payload } : null);
    });
    return () => {
      live = false;
    };
  }, [signedIn]);

  if (!sharedEnabled) {
    return <Page>Store demand needs the shared database and logins. They are only on when the app runs on your own machine.</Page>;
  }
  if (!signedIn || copy === "loading") return <Page>Loading…</Page>;
  if (!copy) return <Page>No data yet: the commercial team has not uploaded the data file.</Page>;

  const user = session.user;
  const stores = copy.data.stores;
  const code = user.role === "store" ? user.storeCode ?? "" : chosen;
  const store = stores.find((s) => s.code === code);

  return (
    <Page>
      <h1 className="mb-2 text-xl font-semibold text-zinc-900">Store demand</h1>
      {user.role === "commercial" && (
        <label className="mb-4 flex items-center gap-2 text-zinc-600">
          View as store
          <select value={chosen} onChange={(e) => setChosen(e.target.value)} className="rounded-md border border-zinc-300 px-2 py-1">
            <option value="">Choose a store</option>
            {stores.map((s) => (
              <option key={s.code} value={s.code}>
                {s.code} · {s.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {code && (
        <p className="text-zinc-800">
          Store <span className="font-medium">{code}</span>
          {store ? ` · ${store.name}` : " (not in the store list of the latest file)"}
        </p>
      )}
      <p className="mt-1 text-zinc-500">
        Data as of {copy.uploadDate}: {copy.data.items.rows.length.toLocaleString()} items, {stores.length} stores. Entering your
        demand comes next.
      </p>
    </Page>
  );
}

function Page({ children }: { children: React.ReactNode }) {
  return <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 text-sm text-zinc-600 sm:px-6">{children}</main>;
}
