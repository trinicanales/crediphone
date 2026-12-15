import type { Metadata } from "next";

// SOLO PRUEBAS: que los buscadores nunca la guarden
export const metadata: Metadata = {
  title: "Prueba de transferencias",
  robots: { index: false, follow: false, nocache: true },
  referrer: "no-referrer",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
