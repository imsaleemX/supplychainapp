import type { Metadata } from "next";
import OverviewView from "./overview-view";

export const metadata: Metadata = { title: "Overview · Stock cover & replenishment" };

export default function OverviewPage() {
  return <OverviewView />;
}
