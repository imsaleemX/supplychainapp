import type { Metadata } from "next";
import RequestsView from "./requests-view";

export const metadata: Metadata = { title: "Store requests · Supply Chain" };

export default function StoreRequestsPage() {
  return <RequestsView />;
}
