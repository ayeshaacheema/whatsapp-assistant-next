import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Dukaan Assistant",
  description: "WhatsApp voice bookkeeping assistant for shopkeepers (AWT Assignment 4)",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
