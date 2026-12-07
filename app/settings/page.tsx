import type { Metadata } from "next";
import SettingsView from "./settings-view";

export const metadata: Metadata = { title: "Settings · Stock cover & replenishment" };

export default function SettingsPage() {
  return <SettingsView />;
}
