import type { Metadata } from "next";
import Dashboard from "./dashboard";

export const metadata: Metadata = { title: "All items · Stock cover & replenishment" };

export default function ItemsPage() {
  return <Dashboard />;
}
