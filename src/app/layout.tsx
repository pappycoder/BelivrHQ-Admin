import type { Metadata } from "next";
import "./globals.css";
import { APP_NAME } from "../lib/brand";
export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: APP_NAME + " · Control centre",
  applicationName: APP_NAME,
  description: "Private BelivrHQ platform administration",
  robots: { index: false, follow: false },
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
