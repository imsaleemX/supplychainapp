import type { Metadata } from "next";
import OrdersView from "./orders-view";

export const metadata: Metadata = { title: "Open orders · Stock cover & replenishment" };

export default function OrdersPage() {
  return <OrdersView />;
}
