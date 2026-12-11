import type { Metadata } from "next";
import Link from "next/link";
import BrandPicker from "./brand-picker";
import "./globals.css";

export const metadata: Metadata = {
  title: "Stock cover & replenishment",
  description: "Commercial intelligence: stock cover and what to reorder",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full flex flex-col font-sans">
        <nav className="border-b border-zinc-200 bg-white">
          <div className="mx-auto flex w-full max-w-7xl items-center gap-6 px-4 py-3 text-sm sm:px-6">
            <span className="font-semibold text-zinc-900">Supply Chain</span>
            <Link href="/" className="text-zinc-600 hover:text-violet-700">Vendors</Link>
            <Link href="/orders" className="text-zinc-600 hover:text-violet-700">Open orders</Link>
            <Link href="/sell-through" className="text-zinc-600 hover:text-violet-700">Sell-through</Link>
            <Link href="/items" className="text-zinc-600 hover:text-violet-700">All items</Link>
            <Link href="/settings" className="text-zinc-600 hover:text-violet-700">Settings</Link>
            <BrandPicker />
          </div>
        </nav>
        {children}
      </body>
    </html>
  );
}
