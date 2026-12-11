import type { Metadata } from "next";
import OverviewView from "./overview-view";

export const metadata: Metadata = { title: "Commercial overview · Supply Chain" };

export default function OverviewPage() {
  return <OverviewView />;
}
