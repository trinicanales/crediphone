"use client";

import { useEffect, useState } from "react";
import { ModalWhatsAppEstado } from "@/components/reparaciones/ModalWhatsAppEstado";
import { EVENTO_MENSAJE_ESTADO, type PeticionMensajeEstado } from "@/lib/reparaciones/mensaje-estado";

/** Único lugar donde se ofrece el mensaje al cliente tras un cambio de estado. */
export function MensajeEstadoHost() {
  const [peticion, setPeticion] = useState<PeticionMensajeEstado | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  useEffect(() => {
    const alPedir = (e: Event) => {
      const p = (e as CustomEvent<PeticionMensajeEstado>).detail;
      if (!p.orden.clienteTelefono) {
        // Antes no pasaba nada y parecía que el sistema "no mandó el mensaje"
        setAviso(`La orden ${p.orden.folio} no tiene teléfono del cliente: no se pudo preparar el mensaje.`);
        setTimeout(() => setAviso(null), 6000);
        return;
      }
      setPeticion(p);
    };
    window.addEventListener(EVENTO_MENSAJE_ESTADO, alPedir);
    return () => window.removeEventListener(EVENTO_MENSAJE_ESTADO, alPedir);
  }, []);

  return (
    <>
      {peticion && (
        <ModalWhatsAppEstado
          isOpen
          onClose={() => setPeticion(null)}
          orden={peticion.orden}
          nuevoEstado={peticion.nuevoEstado}
          notas={peticion.notas}
        />
      )}
      {aviso && (
        <div
          className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[10000] rounded-xl px-4 py-3 text-sm shadow-lg"
          style={{ background: "var(--color-warning-bg)", color: "var(--color-warning-text)", border: "1px solid var(--color-warning)" }}
          role="status"
        >
          {aviso}
        </div>
      )}
    </>
  );
}
