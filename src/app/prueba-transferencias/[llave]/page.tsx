"use client";

/**
 * SOLO PRUEBAS. Página sin inicio de sesión (la llave va en el enlace) que
 * muestra los avisos de BanCoppel que manda el celular lector y deja marcar
 * cada uno como revisado con el nombre de quien lo revisó.
 */
import React, { useCallback, useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import { CheckCircle2, Volume2, VolumeX, WifiOff, FlaskConical } from "lucide-react";
import { Button } from "@/components/ui/Button";

interface Aviso {
  id: string;
  recibidoAt: string;
  avisoAt: string | null;
  app: string | null;
  titulo: string | null;
  texto: string | null;
  monto: number | null;
  repeticiones: number;
  confirmado: boolean;
  confirmadoPor: string | null;
  confirmadoAt: string | null;
}

const CADA_MS = 5000;

function fmtMonto(n: number | null) {
  if (n === null) return "Sin monto";
  return new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN" }).format(n);
}

function fmtHora(d: string | null) {
  if (!d) return "--:--";
  return new Intl.DateTimeFormat("es-MX", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    timeZone: "America/Mexico_City",
  }).format(new Date(d));
}

function fmtDia(d: string) {
  return new Intl.DateTimeFormat("es-MX", {
    weekday: "short",
    day: "2-digit",
    month: "short",
    timeZone: "America/Mexico_City",
  }).format(new Date(d));
}

function retrasoSegundos(a: Aviso) {
  if (!a.avisoAt) return null;
  const s = Math.round((new Date(a.recibidoAt).getTime() - new Date(a.avisoAt).getTime()) / 1000);
  return Number.isFinite(s) ? s : null;
}

function sonar() {
  try {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new Ctx();
    [0, 0.25].forEach((t) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = 880;
      g.gain.setValueAtTime(0.3, ctx.currentTime + t);
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + t + 0.2);
      o.connect(g);
      g.connect(ctx.destination);
      o.start(ctx.currentTime + t);
      o.stop(ctx.currentTime + t + 0.2);
    });
    if ("vibrate" in navigator) navigator.vibrate([200, 100, 200]);
  } catch {
    // sin sonido disponible
  }
}

export default function PruebaTransferenciasPage() {
  const params = useParams<{ llave: string }>();
  const llave = params?.llave ?? "";

  const [avisos, setAvisos] = useState<Aviso[]>([]);
  const [cargando, setCargando] = useState(true);
  const [sinAcceso, setSinAcceso] = useState(false);
  const [falla, setFalla] = useState(false);
  const [ultimaRevision, setUltimaRevision] = useState<Date | null>(null);
  const [sonido, setSonido] = useState(false);
  const [nombre, setNombre] = useState("");
  const [guardando, setGuardando] = useState<string | null>(null);
  const [nuevos, setNuevos] = useState<Set<string>>(new Set());
  const conocidos = useRef<Set<string> | null>(null);
  const sonidoRef = useRef(false);

  useEffect(() => {
    sonidoRef.current = sonido;
  }, [sonido]);

  useEffect(() => {
    try {
      setNombre(localStorage.getItem("prueba-transferencias-nombre") ?? "");
    } catch {
      // sin almacenamiento
    }
  }, []);

  const cargar = useCallback(async () => {
    try {
      const res = await fetch(`/api/prueba-transferencias/lista/${encodeURIComponent(llave)}`, { cache: "no-store" });
      if (res.status === 401) {
        setSinAcceso(true);
        return;
      }
      const json = await res.json();
      if (!json.success) throw new Error(json.error);
      const lista: Aviso[] = json.data;
      if (conocidos.current) {
        const llegaron = lista.filter((a) => !conocidos.current!.has(a.id)).map((a) => a.id);
        if (llegaron.length) {
          setNuevos((prev) => new Set([...prev, ...llegaron]));
          if (sonidoRef.current) sonar();
        }
      }
      conocidos.current = new Set(lista.map((a) => a.id));
      setAvisos(lista);
      setFalla(false);
      setUltimaRevision(new Date());
    } catch {
      setFalla(true);
    } finally {
      setCargando(false);
    }
  }, [llave]);

  useEffect(() => {
    cargar();
    const t = setInterval(cargar, CADA_MS);
    const alVolver = () => document.visibilityState === "visible" && cargar();
    document.addEventListener("visibilitychange", alVolver);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", alVolver);
    };
  }, [cargar]);

  async function marcarRevisado(id: string) {
    const quien = nombre.trim();
    if (!quien) {
      alert("Escribe tu nombre arriba antes de marcar.");
      return;
    }
    try {
      localStorage.setItem("prueba-transferencias-nombre", quien);
    } catch {
      // sin almacenamiento
    }
    setGuardando(id);
    try {
      const res = await fetch(`/api/prueba-transferencias/lista/${encodeURIComponent(llave)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, nombre: quien }),
      });
      const json = await res.json();
      if (!json.success && res.status !== 409) alert(json.error ?? "No se pudo marcar");
      await cargar();
    } finally {
      setGuardando(null);
    }
  }

  if (sinAcceso) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6" style={{ background: "var(--color-bg-base)" }}>
        <p style={{ color: "var(--color-text-secondary)" }}>Este enlace no es válido.</p>
      </div>
    );
  }

  const pendientes = avisos.filter((a) => !a.confirmado).length;

  return (
    <div className="min-h-screen" style={{ background: "var(--color-bg-base)", fontFamily: "var(--font-ui)" }}>
      <div
        className="px-4 py-2 text-sm font-semibold flex items-center gap-2"
        style={{ background: "var(--color-warning-bg)", color: "var(--color-warning)" }}
      >
        <FlaskConical className="w-4 h-4" />
        SOLO PRUEBA. No usar para entregar mercancía todavía.
      </div>

      <div className="max-w-2xl mx-auto p-4 space-y-4">
        <header className="space-y-1">
          <h1 className="text-2xl font-bold" style={{ color: "var(--color-primary)" }}>
            Transferencias BanCoppel
          </h1>
          <p className="text-sm" style={{ color: "var(--color-text-secondary)" }}>
            {pendientes} sin revisar · se actualiza cada 5 segundos
          </p>
        </header>

        <div
          className="rounded-xl p-3 flex flex-wrap items-center gap-3"
          style={{ background: "var(--color-bg-surface)", border: "1px solid var(--color-border-subtle)", boxShadow: "var(--shadow-xs)" }}
        >
          <input
            value={nombre}
            onChange={(e) => setNombre(e.target.value)}
            placeholder="Tu nombre"
            className="flex-1 min-w-[140px] rounded-lg px-3 py-2 text-sm outline-none"
            style={{ background: "var(--color-bg-base)", border: "1px solid var(--color-border)", color: "var(--color-text-primary)" }}
          />
          <Button variant="secondary" size="sm" onClick={() => { setSonido((s) => !s); if (!sonido) sonar(); }}>
            {sonido ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
            {sonido ? "Sonido activado" : "Activar sonido"}
          </Button>
        </div>

        <div className="flex items-center gap-2 text-xs" style={{ color: falla ? "var(--color-danger)" : "var(--color-text-muted)" }}>
          {falla && <WifiOff className="w-4 h-4" />}
          {falla
            ? "Sin conexión con CrediPhone. Revisa el internet de este equipo."
            : ultimaRevision
            ? `Última revisión ${fmtHora(ultimaRevision.toISOString())}`
            : "Cargando..."}
        </div>

        {cargando ? null : avisos.length === 0 ? (
          <div
            className="rounded-xl p-8 text-center text-sm"
            style={{ background: "var(--color-bg-surface)", color: "var(--color-text-secondary)", border: "1px dashed var(--color-border)" }}
          >
            Todavía no llega ningún aviso del celular.
          </div>
        ) : (
          <ul className="space-y-3">
            {avisos.map((a) => {
              const retraso = retrasoSegundos(a);
              const esNuevo = nuevos.has(a.id) && !a.confirmado;
              return (
                <li
                  key={a.id}
                  className="rounded-xl p-4 space-y-2"
                  style={{
                    background: a.confirmado ? "var(--color-success-bg)" : esNuevo ? "var(--color-accent-light)" : "var(--color-bg-surface)",
                    border: `1px solid ${a.confirmado ? "var(--color-success)" : esNuevo ? "var(--color-accent)" : "var(--color-border-subtle)"}`,
                    boxShadow: "var(--shadow-sm)",
                  }}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="text-2xl font-bold" style={{ fontFamily: "var(--font-data)", color: "var(--color-primary)" }}>
                        {fmtMonto(a.monto)}
                      </div>
                      <div className="text-xs" style={{ fontFamily: "var(--font-data)", color: "var(--color-text-muted)" }}>
                        {fmtDia(a.recibidoAt)} · aviso {fmtHora(a.avisoAt)} · llegó {fmtHora(a.recibidoAt)}
                        {retraso !== null && ` · ${retraso} s`}
                        {a.repeticiones > 1 && ` · repetido ${a.repeticiones} veces`}
                      </div>
                    </div>
                    {a.confirmado ? (
                      <div className="text-right text-xs" style={{ color: "var(--color-success)" }}>
                        <CheckCircle2 className="w-6 h-6 ml-auto" />
                        <div className="font-semibold">{a.confirmadoPor}</div>
                        <div style={{ fontFamily: "var(--font-data)" }}>{fmtHora(a.confirmadoAt)}</div>
                      </div>
                    ) : (
                      <Button size="sm" onClick={() => marcarRevisado(a.id)} disabled={guardando === a.id}>
                        <CheckCircle2 className="w-4 h-4" />
                        {guardando === a.id ? "Guardando" : "Revisado"}
                      </Button>
                    )}
                  </div>
                  {a.titulo && (
                    <div className="text-sm font-semibold" style={{ color: "var(--color-text-primary)" }}>
                      {a.titulo}
                    </div>
                  )}
                  {a.texto && (
                    <div className="text-sm whitespace-pre-wrap break-words" style={{ color: "var(--color-text-secondary)" }}>
                      {a.texto}
                    </div>
                  )}
                  {a.app && (
                    <div className="text-[11px]" style={{ fontFamily: "var(--font-mono)", color: "var(--color-text-muted)" }}>
                      {a.app}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
