import type { Metadata } from "next";
import SellThroughView from "./sell-through-view";

export const metadata: Metadata = { title: "Sell-through · Stock cover & replenishment" };

export default function SellThroughPage() {
  return <SellThroughView />;
}
