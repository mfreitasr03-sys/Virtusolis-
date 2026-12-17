import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";
import { Nav } from "../src/components/Nav";
import { Copilot } from "../src/components/Copilot";
import { Sessao } from "../src/components/Sessao";

export const metadata: Metadata = {
  title: "Virtusolis AI Hub",
  description: "Estrutura comercial Virtusolis — Dashboard, Radar, RFQ Intelligence, Pipeline.",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="pt-BR">
      <body><div className="shell"><Sessao><Nav />{children}<Copilot /></Sessao></div></body>
    </html>
  );
}
