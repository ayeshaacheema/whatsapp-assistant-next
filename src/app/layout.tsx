import type { Metadata } from "next";
import { connection } from "next/server";
import "./globals.css";

export const metadata: Metadata = {
  title: "Dukaan Assistant",
  description: "WhatsApp voice bookkeeping assistant for shopkeepers (AWT Assignment 4)",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Render per request so Next.js can put the CSP nonce from proxy.ts on its scripts.
  await connection();
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
