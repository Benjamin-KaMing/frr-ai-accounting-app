import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "FRR AI Accounting",
  description: "Internal accounting and SFC FRR workflow application"
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
