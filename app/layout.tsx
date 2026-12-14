import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Project Invoice — Eenvoudig factuurbeheer",
  description: "Beheer inkomende en uitgaande facturen op één plek."
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="nl"><body>{children}</body></html>;
}
