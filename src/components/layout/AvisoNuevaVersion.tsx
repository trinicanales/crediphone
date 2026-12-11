"use client";

import { useEffect, useState } from "react";

const MI_VERSION = process.env.NEXT_PUBLIC_BUILD_ID ?? "";

/**
 * Si se publica una versión nueva mientras la pantalla sigue abierta (el POS suele quedarse todo el día),
 * la pantalla vieja y el servidor nuevo dejan de entenderse. Este aviso pide recargar.
 */
export function AvisoNuevaVersion() {
  const [hayNueva, setHayNueva] = useState(false);

  useEffect(() => {
    if (!MI_VERSION) return;
    let vivo = true;
    const revisar = async () => {
      try {
        const res = await fetch("/api/version", { cache: "no-store" });
        const data = await res.json();
        if (vivo && data?.version && data.version !== MI_VERSION) setHayNueva(true);
      } catch {
        /* sin conexión: se revisa después */
      }
    };
    const intervalo = setInterval(revisar, 3 * 60 * 1000);
    const alVolver = () => { if (document.visibilityState === "visible") void revisar(); };
    document.addEventListener("visibilitychange", alVolver);
    void revisar();
    return () => {
      vivo = false;
      clearInterval(intervalo);
      document.removeEventListener("visibilitychange", alVolver);
    };
  }, []);

  if (!hayNueva) return null;
  return (
    <div
      className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[10000] flex items-center gap-3 rounded-xl px-4 py-3 text-sm shadow-lg"
      style={{ background: "var(--color-primary)", color: "var(--color-primary-text)" }}
      role="alert"
    >
      <span>Hay una versión nueva del sistema.</span>
      <button
        type="button"
        onClick={() => window.location.reload()}
        className="rounded-lg px-3 py-1 font-semibold"
        style={{ background: "var(--color-bg-surface)", color: "var(--color-text-primary)" }}
      >
        Recargar
      </button>
    </div>
  );
}
