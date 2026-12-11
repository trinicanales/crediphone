"use client";

import { useEffect, useState } from "react";
import { ComprobantePagoModal } from "@/components/print/ComprobantePagoModal";
import { EVENTO_COMPROBANTE, type PeticionComprobante } from "@/lib/print/mostrar-comprobante";

/** Único lugar donde se muestra el comprobante de cobros, anticipos y entregas. */
export function ComprobanteHost() {
  const [datos, setDatos] = useState<PeticionComprobante | null>(null);

  useEffect(() => {
    const alPedir = (e: Event) => setDatos((e as CustomEvent<PeticionComprobante>).detail);
    window.addEventListener(EVENTO_COMPROBANTE, alPedir);
    return () => window.removeEventListener(EVENTO_COMPROBANTE, alPedir);
  }, []);

  if (!datos) return null;
  return <ComprobantePagoModal isOpen onClose={() => setDatos(null)} datos={datos} />;
}
