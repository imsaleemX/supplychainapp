import { Suspense } from "react";
import ManagerHome from "./manager-home";

export default function Home() {
  return (
    // ManagerHome reads the selected vendor from the address, so it renders in the browser.
    <Suspense fallback={<main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 text-sm text-zinc-500 sm:px-6">Loading…</main>}>
      <ManagerHome />
    </Suspense>
  );
}
