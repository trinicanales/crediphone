"use client";

/**
 * Ficha de seguimiento: se abre al tocar un pendiente del dashboard (equipo listo sin recoger,
 * presupuesto sin respuesta). Junta en una sola vista lo que el empleado necesita para actuar:
 * quién es el cliente, cómo va el servicio, cuánto debe, cuándo se le avisó y el mensaje listo para
 * mandar por WhatsApp (el mismo catálogo que usa el stepper). No cambia el estado de la orden.
 */

import { useCallback, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import Link from "next/link";
import { MessageCircle, Phone, Copy, Check, ExternalLink, History } from "lucide-react";
import { Modal } from "@/components/ui/Modal";
import { StepperReparacion } from "@/components/reparaciones/StepperReparacion";
import type { OrdenReparacionDetallada } from "@/types";
import { construirMensaje, plantillaSeguimiento, PLANTILLAS_BORRADOR_LEGAL, DIAS_SIN_CARGO, type DatosMensaje } from "@/lib/reparaciones/plantillas-whatsapp";
import { datosMensajeDesdeOrden } from "@/lib/reparaciones/datos-mensaje";
import { totalACobrar } from "@/lib/reparaciones/saldo";

interface Aviso {
  id: string;
  tipo: string;
  canal: string | null;
  resultado: string | null;
  enviado_en: string;
  notas: string | null;
}

interface Props {
  ordenId: string;
  /** Días que lleva la orden en su estado actual (los calcula el panel). */
  dias: number;
  onClose: () => void;
  /** Se llama cuando se registró un aviso, para que el panel se actualice. */
  onAvisado?: () => void;
}

const dinero = (n: number) => `$${n.toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function etiquetaAviso(tipo: string): string {
  if (tipo === "contacto_manual") return "Contacto registrado (llamada u otro medio)";
  const clave = tipo.replace(/^whatsapp_/, "");
  const nombres: Record<string, string> = {
    listo: "WhatsApp: equipo listo", listo_15: "WhatsApp: te extrañamos (15 días)", listo_30: "WhatsApp: aviso de plazo vencido",
    listo_60: "WhatsApp: segundo aviso", listo_90: "WhatsApp: último aviso", presupuesto: "WhatsApp: presupuesto",
    presupuesto_recordatorio: "WhatsApp: recordatorio de presupuesto", no_reparable: "WhatsApp: equipo no reparable",
    entregado: "WhatsApp: entrega", cancelado: "WhatsApp: cancelación", aprobado: "WhatsApp: aprobado",
    esperando_piezas: "WhatsApp: esperando piezas", en_reparacion: "WhatsApp: en reparación", diagnostico: "WhatsApp: diagnóstico",
  };
  return tipo.startsWith("whatsapp_") ? (nombres[clave] ?? `WhatsApp: ${clave}`) : tipo;
}

function fechaCorta(iso: string): string {
  return new Date(iso).toLocaleDateString("es-MX", { day: "numeric", month: "short", year: "numeric", timeZone: "America/Mexico_City" });
}

/** Qué sigue según el estado y los días, en palabras para el empleado. */
function guiaDeAccion(estado: string, dias: number, saldo: number): { texto: string; tono: "info" | "media" | "alta" } {
  if (estado === "presupuesto") {
    return dias >= 7
      ? { texto: "Más de una semana sin respuesta. Llama al cliente; si no contesta, deja el recordatorio por WhatsApp y anótalo.", tono: "alta" }
      : { texto: "El cliente aún no autoriza. Mándale el recordatorio y dale la opción de decidir desde su enlace.", tono: "media" };
  }
  const cobro = saldo > 0 ? ` Al recogerlo debe pagar ${dinero(saldo)}.` : " Ya está pagado: solo debe pasar por él.";
  if (dias >= 90) return { texto: `Más de 90 días. Insiste por todos los medios y deja constancia de cada intento. No se dispone del equipo sin la validación del abogado.${cobro}`, tono: "alta" };
  if (dias >= 60) return { texto: `Más de 60 días sin recoger. Llama además de escribir y registra cada intento.${cobro}`, tono: "alta" };
  if (dias >= DIAS_SIN_CARGO) return { texto: `Venció el plazo de ${DIAS_SIN_CARGO} días sin cargo. Manda el aviso formal e intenta llamar.${cobro}`, tono: "alta" };
  if (dias >= 15) return { texto: `Lleva ${dias} días listo; aún está dentro del plazo sin cargo. Invítalo a pasar.${cobro}`, tono: "media" };
  return { texto: `Recién listo. Avísale que ya puede pasar.${cobro}`, tono: "info" };
}

const TONOS = {
  info: { fondo: "var(--color-info-bg)", borde: "var(--color-info)", texto: "var(--color-info-text)" },
  media: { fondo: "var(--color-warning-bg)", borde: "var(--color-warning)", texto: "var(--color-warning-text)" },
  alta: { fondo: "var(--color-danger-bg)", borde: "var(--color-danger)", texto: "var(--color-danger-text)" },
} as const;

function Boton({ children, onClick, href, primario, deshabilitado, estilo }: {
  children: ReactNode; onClick?: () => void; href?: string; primario?: boolean; deshabilitado?: boolean; estilo?: CSSProperties;
}) {
  const [hover, setHover] = useState(false);
  const style: CSSProperties = {
    background: primario ? (hover ? "var(--color-accent-hover)" : "var(--color-accent)") : (hover ? "var(--color-bg-elevated)" : "var(--color-bg-surface)"),
    color: primario ? "var(--color-text-inverted)" : "var(--color-text-primary)",
    border: primario ? "1px solid var(--color-accent)" : "1px solid var(--color-border)",
    opacity: deshabilitado ? 0.5 : 1,
    cursor: deshabilitado ? "not-allowed" : "pointer",
    transition: "background var(--duration-normal) var(--ease-smooth)",
    ...estilo,
  };
  const clases = "inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-sm font-semibold";
  if (href && !deshabilitado) {
    return (
      <Link href={href} className={clases} style={style} onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>
        {children}
      </Link>
    );
  }
  return (
    <button type="button" className={clases} style={style} disabled={deshabilitado} onClick={onClick}
      onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>
      {children}
    </button>
  );
}

export function FichaSeguimiento({ ordenId, dias, onClose, onAvisado }: Props) {
  const [orden, setOrden] = useState<OrdenReparacionDetallada | null>(null);
  const [negocio, setNegocio] = useState<Partial<DatosMensaje["negocio"]>>({});
  const [avisos, setAvisos] = useState<Aviso[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [mensajeEditado, setMensajeEditado] = useState<string | null>(null);
  const [copiado, setCopiado] = useState(false);
  const [guardando, setGuardando] = useState(false);

  const cargarAvisos = useCallback(async () => {
    try {
      const r = await fetch(`/api/reparaciones/${ordenId}/mensaje-enviado`);
      const d = await r.json();
      if (d?.success) setAvisos(d.data as Aviso[]);
    } catch { /* la ficha funciona sin historial */ }
  }, [ordenId]);

  useEffect(() => {
    let activo = true;
    fetch(`/api/reparaciones/${ordenId}`)
      .then((r) => r.json())
      .then((d) => {
        if (!activo) return;
        if (d?.success && d.data) setOrden(d.data as OrdenReparacionDetallada);
        else setError("No se pudo cargar la orden.");
      })
      .catch(() => { if (activo) setError("No se pudo cargar la orden. Revisa tu conexión."); });
    fetch("/api/configuracion")
      .then((r) => r.json())
      .then((d) => {
        if (!activo || !d?.success || !d.data) return;
        setNegocio({
          nombre: d.data.nombreEmpresa || undefined,
          direccion: d.data.direccionEmpresa || undefined,
          telefono: d.data.telefonoEmpresa || undefined,
        });
      })
      .catch(() => { /* datos por defecto */ });
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void cargarAvisos();
    return () => { activo = false; };
  }, [ordenId, cargarAvisos]);

  const clave = orden ? plantillaSeguimiento(orden.estado, dias) : null;
  const mensajeBase = useMemo(
    () => (orden && clave ? construirMensaje(clave, datosMensajeDesdeOrden(orden, { diasEnEstado: dias, negocio })) : ""),
    [orden, clave, dias, negocio]
  );
  const mensaje = mensajeEditado ?? mensajeBase;

  const total = orden ? totalACobrar(orden) : 0;
  const anticipos = Number(orden?.totalAnticipos ?? 0);
  const saldo = Math.max(0, total - anticipos);
  const telefono = (orden?.clienteTelefono ?? "").replace(/\D/g, "");
  const nombre = orden ? `${orden.clienteNombre ?? ""} ${orden.clienteApellido ?? ""}`.trim() : "";
  const guia = orden ? guiaDeAccion(orden.estado, dias, saldo) : null;
  const esBorradorLegal = !!clave && PLANTILLAS_BORRADOR_LEGAL.includes(clave);

  async function registrar(plantilla: string, notas?: string) {
    try {
      await fetch(`/api/reparaciones/${ordenId}/mensaje-enviado`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ plantilla, diasEnEstado: dias, notas }),
      });
      await cargarAvisos();
      onAvisado?.();
    } catch { /* sin constancia, pero la acción ya se hizo */ }
  }

  function enviarWhatsApp() {
    if (!telefono || !clave) return;
    const numero = telefono.startsWith("52") ? telefono : `52${telefono}`;
    void registrar(clave);
    window.open(`https://wa.me/${numero}?text=${encodeURIComponent(mensaje)}`, "_blank");
  }

  async function copiar() {
    try {
      await navigator.clipboard.writeText(mensaje);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
    } catch { /* el navegador no dejó copiar */ }
  }

  async function yaContacte() {
    setGuardando(true);
    await registrar("contacto_manual", "Se contactó al cliente por llamada u otro medio");
    setGuardando(false);
  }

  return (
    <Modal isOpen onClose={onClose} title="Seguimiento del cliente" size="lg">
      {error && <p className="text-sm" style={{ color: "var(--color-danger-text)" }}>{error}</p>}
      {!orden && !error && <p className="text-sm" style={{ color: "var(--color-text-secondary)" }}>Cargando…</p>}
      {orden && (
        <div className="space-y-4">
          {/* Cabecera: cliente y equipo */}
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-base font-bold truncate" style={{ color: "var(--color-text-primary)" }}>{nombre || "Cliente"}</p>
              <p className="text-sm font-mono" style={{ color: "var(--color-text-secondary)" }}>{orden.clienteTelefono || "Sin teléfono"}</p>
            </div>
            <div className="text-right">
              <p className="text-sm font-semibold font-mono" style={{ color: "var(--color-text-primary)" }}>{orden.folio}</p>
              <p className="text-xs" style={{ color: "var(--color-text-secondary)" }}>
                {orden.marcaDispositivo} {orden.modeloDispositivo}
              </p>
            </div>
          </div>

          <StepperReparacion estado={orden.estado} compact />

          {/* Resumen del servicio */}
          <div className="rounded-lg p-3 space-y-1.5 text-sm" style={{ background: "var(--color-bg-elevated)", border: "1px solid var(--color-border-subtle)" }}>
            {orden.problemaReportado && (
              <p style={{ color: "var(--color-text-secondary)" }}>
                <span style={{ color: "var(--color-text-muted)" }}>Falla: </span>{orden.problemaReportado}
              </p>
            )}
            <p style={{ color: "var(--color-text-secondary)" }}>
              <span style={{ color: "var(--color-text-muted)" }}>Lleva en este estado: </span>
              <span className="font-mono font-semibold" style={{ color: "var(--color-text-primary)" }}>{dias} días</span>
            </p>
            {total > 0 && (
              <p className="font-mono" style={{ color: "var(--color-text-secondary)" }}>
                Total {dinero(total)} · Anticipo {dinero(anticipos)} ·{" "}
                <span className="font-semibold" style={{ color: saldo > 0 ? "var(--color-warning-text)" : "var(--color-success-text)" }}>
                  {saldo > 0 ? `Saldo ${dinero(saldo)}` : "Pagado"}
                </span>
              </p>
            )}
          </div>

          {/* Qué hacer */}
          {guia && (
            <div className="rounded-lg p-3 text-sm" style={{ background: TONOS[guia.tono].fondo, border: `1px solid ${TONOS[guia.tono].borde}`, color: TONOS[guia.tono].texto }}>
              {guia.texto}
            </div>
          )}

          {/* Mensaje */}
          {clave && (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-semibold" style={{ color: "var(--color-text-primary)" }}>Mensaje para el cliente</p>
                {mensajeEditado !== null && (
                  <button type="button" className="text-xs font-medium" style={{ color: "var(--color-accent)" }} onClick={() => setMensajeEditado(null)}>
                    Restaurar texto original
                  </button>
                )}
              </div>
              {esBorradorLegal && (
                <p className="text-xs" style={{ color: "var(--color-warning-text)" }}>
                  Este texto es borrador: espera la validación del abogado.
                </p>
              )}
              <textarea
                value={mensaje}
                onChange={(e) => setMensajeEditado(e.target.value)}
                rows={10}
                className="w-full rounded-lg p-3 text-sm"
                style={{ background: "var(--color-bg-surface)", border: "1px solid var(--color-border)", color: "var(--color-text-primary)", resize: "vertical" }}
              />
            </div>
          )}

          {/* Acciones */}
          <div className="flex flex-wrap gap-2">
            <Boton primario onClick={enviarWhatsApp} deshabilitado={!telefono || !clave}>
              <MessageCircle className="w-4 h-4" /> Enviar por WhatsApp
            </Boton>
            {telefono && (
              <Boton href={`tel:+52${telefono.replace(/^52/, "")}`}>
                <Phone className="w-4 h-4" /> Llamar
              </Boton>
            )}
            <Boton onClick={copiar} deshabilitado={!mensaje}>
              {copiado ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />} {copiado ? "Copiado" : "Copiar mensaje"}
            </Boton>
            <Boton onClick={yaContacte} deshabilitado={guardando}>
              <Check className="w-4 h-4" /> Ya lo contacté
            </Boton>
            <Boton href={`/dashboard/reparaciones?orden=${orden.id}`}>
              <ExternalLink className="w-4 h-4" /> Ver orden completa
            </Boton>
          </div>
          {!telefono && (
            <p className="text-xs" style={{ color: "var(--color-danger-text)" }}>Este cliente no tiene teléfono registrado: no se puede avisar por WhatsApp.</p>
          )}

          {/* Historial de avisos */}
          <div className="space-y-1.5">
            <p className="flex items-center gap-1.5 text-sm font-semibold" style={{ color: "var(--color-text-primary)" }}>
              <History className="w-4 h-4" /> Avisos al cliente
            </p>
            {avisos.length === 0 ? (
              <p className="text-xs" style={{ color: "var(--color-text-muted)" }}>Todavía no se le ha avisado.</p>
            ) : (
              <ul className="space-y-1">
                {avisos.map((a) => (
                  <li key={a.id} className="flex items-center justify-between gap-2 text-xs" style={{ color: "var(--color-text-secondary)" }}>
                    <span className="truncate">{etiquetaAviso(a.tipo)}</span>
                    <span className="font-mono whitespace-nowrap" style={{ color: "var(--color-text-muted)" }}>{fechaCorta(a.enviado_en)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}
