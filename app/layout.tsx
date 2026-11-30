import { ClerkProvider } from "@clerk/nextjs";
import type { Metadata } from "next";
import { authConfigured } from "../lib/config";
import "./styles.css";

export const metadata: Metadata = {
  title: "Aktive — Task picker",
  description: "Add a task, open a pack, and draw what to do next.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{authConfigured() ? <ClerkProvider signInUrl="/sign-in">{children}</ClerkProvider> : children}</body>
    </html>
  );
}
