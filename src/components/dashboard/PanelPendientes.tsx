"use client";

import { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import { ListChecks, ChevronRight } from "lucide-react";
import { FichaSeguimiento } from "./FichaSeguimiento";

interface Renglon {
  id: string;
  titulo: string;
  detalle: string;
  href: string;
  accion: string;
  ficha?: { dias: number };
}

interface Grupo {
  id: string;
  titulo: string;
  urgencia: "alta" | "media" | "info";
  total: number;
  renglones: Renglon[];
  verTodoHref?: string;
}

const COLORES = {
  alta: { fondo: "var(--color-danger-bg)", borde: "var(--color-danger)", texto: "var(--color-danger-text)" },
  media: { fondo: "var(--color-warning-bg)", borde: "var(--color-warning)", texto: "var(--color-warning-text)" },
  info: { fondo: "var(--color-info-bg)", borde: "var(--color-info)", texto: "var(--color-info-text)" },
} as const;

function FilaPendiente({ renglon, urgencia, onAbrirFicha }: { renglon: Renglon; urgencia: Grupo["urgencia"]; onAbrirFicha: (r: Renglon) => void }) {
  const [hover, setHover] = useState(false);
  const c = COLORES[urgencia];
  const claseFila = "flex items-center justify-between gap-3 rounded-lg px-3 py-2 w-full text-left";
  const estiloFila = {
    background: hover ? "var(--color-bg-elevated)" : "var(--color-bg-surface)",
    border: "1px solid var(--color-border)",
    transition: "background var(--duration-normal) var(--ease-smooth)",
  };
  const contenido = (
    <>
      <div className="min-w-0">
        <p className="text-sm font-semibold truncate font-mono" style={{ color: "var(--color-text-primary)" }}>
          {renglon.titulo}
        </p>
        <p className="text-xs truncate" style={{ color: "var(--color-text-secondary)" }}>
          {renglon.detalle}
        </p>
      </div>
      <span
        className="flex items-center gap-1 text-xs font-semibold whitespace-nowrap rounded-md px-2 py-1"
        style={{ background: c.fondo, color: c.texto, border: `1px solid ${c.borde}` }}
      >
        {renglon.accion}
        <ChevronRight className="w-3 h-3" />
      </span>
    </>
  );
  // Los renglones con ficha abren el resumen del cliente; los demás llevan directo a su pantalla
  if (renglon.ficha) {
    return (
      <button type="button" className={claseFila} style={estiloFila} onClick={() => onAbrirFicha(renglon)}
        onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>
        {contenido}
      </button>
    );
  }
  return (
    <Link href={renglon.href} className={claseFila} style={estiloFila}
      onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>
      {contenido}
    </Link>
  );
}

function BloqueGrupo({ grupo, onAbrirFicha }: { grupo: Grupo; onAbrirFicha: (r: Renglon) => void }) {
  const c = COLORES[grupo.urgencia];
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className="inline-flex items-center justify-center min-w-[24px] h-6 px-1.5 rounded-full text-xs font-bold font-mono"
            style={{ background: c.fondo, color: c.texto, border: `1px solid ${c.borde}` }}
          >
            {grupo.total}
          </span>
          <h3 className="text-sm font-semibold truncate" style={{ color: "var(--color-text-primary)" }}>
            {grupo.titulo}
          </h3>
        </div>
        {grupo.verTodoHref && (
          <Link href={grupo.verTodoHref} className="text-xs font-medium whitespace-nowrap" style={{ color: "var(--color-accent)" }}>
            Ver todos
          </Link>
        )}
      </div>
      <div className="space-y-1.5">
        {grupo.renglones.map((r) => (
          <FilaPendiente key={r.id} renglon={r} urgencia={grupo.urgencia} onAbrirFicha={onAbrirFicha} />
        ))}
        {grupo.total > grupo.renglones.length && (
          <p className="text-xs px-1" style={{ color: "var(--color-text-muted)" }}>
            y {grupo.total - grupo.renglones.length} más
          </p>
        )}
      </div>
    </div>
  );
}

/**
 * "Pendientes": lo que el usuario puede resolver hoy, según su rol. Se oculta si no hay nada.
 * El número cuenta solo lo accionable; al resolverlo desaparece (no se acumula como una bandeja).
 */
export function PanelPendientes() {
  const [grupos, setGrupos] = useState<Grupo[]>([]);
  const [total, setTotal] = useState(0);
  const [fichaAbierta, setFichaAbierta] = useState<{ ordenId: string; dias: number } | null>(null);

  const cargar = useCallback(async () => {
    try {
      const res = await fetch("/api/dashboard/pendientes");
      const json = await res.json();
      if (json.success) {
        setGrupos(json.data.grupos ?? []);
        setTotal(json.data.total ?? 0);
      }
    } catch {
      // silencioso: el dashboard sigue funcionando sin este panel
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void cargar();
    const t = setInterval(cargar, 120_000);
    const alVolver = () => document.visibilityState === "visible" && cargar();
    document.addEventListener("visibilitychange", alVolver);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", alVolver);
    };
  }, [cargar]);

  if (grupos.length === 0) return null;

  const hayAlta = grupos.some((g) => g.urgencia === "alta");

  return (
    <section
      className="rounded-xl p-4 mb-6 space-y-4"
      style={{
        background: "var(--color-bg-surface)",
        border: `1px solid ${hayAlta ? "var(--color-danger)" : "var(--color-border)"}`,
      }}
      aria-label="Pendientes"
    >
      <div className="flex items-center gap-2">
        <ListChecks className="w-5 h-5" style={{ color: hayAlta ? "var(--color-danger)" : "var(--color-accent)" }} />
        <h2 className="text-base font-bold" style={{ color: "var(--color-text-primary)" }}>
          Pendientes
        </h2>
        <span className="text-xs font-mono" style={{ color: "var(--color-text-muted)" }}>
          {total} por resolver
        </span>
      </div>
      {grupos.map((g) => (
        <BloqueGrupo key={g.id} grupo={g} onAbrirFicha={(r) => r.ficha && setFichaAbierta({ ordenId: r.id, dias: r.ficha.dias })} />
      ))}
      {fichaAbierta && (
        <FichaSeguimiento
          ordenId={fichaAbierta.ordenId}
          dias={fichaAbierta.dias}
          onClose={() => setFichaAbierta(null)}
          onAvisado={() => void cargar()}
        />
      )}
    </section>
  );
}
