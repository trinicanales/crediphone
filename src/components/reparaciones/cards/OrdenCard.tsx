"use client";

import { useState, useRef, useEffect } from "react";
import {
  Phone, MessageCircle, Copy, ChevronDown, MoreVertical,
  Wrench, Clock, Image as ImageIcon, DollarSign, Shield, Circle,
  Banknote, PackageCheck, Truck, CheckCircle2, Package, AlertTriangle,
} from "lucide-react";
import { EstadoBadge, PrioridadBadge } from "@/components/reparaciones/EstadoBadge";
import { StepperReparacion } from "@/components/reparaciones/StepperReparacion";
import { ModalCancelacion } from "@/components/reparaciones/ModalCancelacion";
import { AccionesOrdenPanel } from "@/components/reparaciones/AccionesOrdenPanel";
import { ModalSegundoDiagnostico } from "@/components/reparaciones/ModalSegundoDiagnostico";
import type { OrdenReparacionDetallada, EstadoOrdenReparacion } from "@/types";
import { generarMensajeSeguimiento, generarLinkWhatsApp } from "@/lib/whatsapp-reparaciones";
import { useAuth } from "@/components/AuthProvider";
import { transicionesManuales } from "@/lib/reparaciones/estados";
import { ofrecerMensajeEstado } from "@/lib/reparaciones/mensaje-estado";
import { ModalAgregarAnticipo } from "@/components/reparaciones/anticipos/ModalAgregarAnticipo";

// ─── Utilidades de módulo ─────────────────────────────────────────────────────
function formatCurrency(n: number) {
  return new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN" }).format(n);
}

// Las transiciones válidas viven en src/lib/reparaciones/estados.ts (fuente única
// compartida con el servidor y ModalCambiarEstado).

const estadoLabels: Record<EstadoOrdenReparacion, string> = {
  recibido:         "Recibido",
  diagnostico:      "En Diagnóstico",
  esperando_piezas: "Esp. Piezas",
  presupuesto:      "Pres. Pendiente",
  aprobado:         "Aprobado",
  en_reparacion:    "En Reparación",
  completado:       "Completado",
  listo_entrega:    "Listo Entrega",
  entregado:        "Entregado",
  no_reparable:     "No Reparable",
  cancelado:        "Cancelado",
};

// ─── Phone Action Menu ────────────────────────────────────────────────────────
function PhoneMenu({ telefono, waHref, onClose }: { telefono: string; waHref?: string; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    }
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, [onClose]);

  const numeroLimpio = telefono.replace(/\D/g, "");

  return (
    <div
      ref={ref}
      className="absolute z-[200] bottom-8 left-0 rounded-xl overflow-hidden"
      style={{
        background: "var(--color-bg-surface)",
        border: "1px solid var(--color-border)",
        boxShadow: "var(--shadow-lg)",
        minWidth: "180px",
      }}
    >
      <a
        href={waHref ?? `https://wa.me/52${numeroLimpio}`}
        target="_blank"
        rel="noopener noreferrer"
        className="flex items-center gap-3 px-4 py-3 text-sm font-medium transition-colors"
        style={{ color: "var(--color-success)", background: "transparent" }}
        onMouseEnter={(e) => (e.currentTarget.style.background = "var(--color-success-bg)")}
        onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
        onClick={onClose}
      >
        <MessageCircle className="w-4 h-4" />
        WhatsApp
      </a>
      <a
        href={`tel:${telefono}`}
        className="flex items-center gap-3 px-4 py-3 text-sm font-medium transition-colors"
        style={{ color: "var(--color-info)", background: "transparent" }}
        onMouseEnter={(e) => (e.currentTarget.style.background = "var(--color-info-bg)")}
        onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
        onClick={onClose}
      >
        <Phone className="w-4 h-4" />
        Llamar
      </a>
      <button
        className="flex items-center gap-3 px-4 py-3 text-sm font-medium w-full text-left transition-colors"
        style={{ color: "var(--color-text-secondary)", background: "transparent" }}
        onMouseEnter={(e) => (e.currentTarget.style.background = "var(--color-bg-elevated)")}
        onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
        onClick={() => { navigator.clipboard.writeText(telefono); onClose(); }}
      >
        <Copy className="w-4 h-4" />
        Copiar número
      </button>
    </div>
  );
}

// ─── Estado Inline Selector ────────────────────────────────────────────────────
function EstadoSelector({
  orden,
  onEstadoChange,
  onClose,
}: {
  orden: OrdenReparacionDetallada;
  onEstadoChange: (nuevoEstado: EstadoOrdenReparacion) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const transiciones = transicionesManuales(orden.estado);

  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    }
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, [onClose]);

  if (transiciones.length === 0) return null;

  return (
    <div
      ref={ref}
      className="absolute z-[200] top-8 left-0 rounded-xl overflow-hidden"
      style={{
        background: "var(--color-bg-surface)",
        border: "1px solid var(--color-border)",
        boxShadow: "var(--shadow-lg)",
        minWidth: "200px",
      }}
    >
      <p className="px-4 py-2 text-xs font-semibold uppercase tracking-wider" style={{ color: "var(--color-text-muted)", borderBottom: "1px solid var(--color-border-subtle)" }}>
        Cambiar a
      </p>
      {transiciones.map((estado) => (
        <button
          key={estado}
          className="flex items-center gap-3 px-4 py-3 text-sm font-medium w-full text-left transition-colors"
          style={{ color: "var(--color-text-primary)", background: "transparent" }}
          onMouseEnter={(e) => (e.currentTarget.style.background = "var(--color-bg-elevated)")}
          onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
          onClick={() => { onEstadoChange(estado); onClose(); }}
        >
          <Circle className="w-2 h-2 flex-shrink-0" style={{ fill: "var(--color-accent)", color: "var(--color-accent)" }} />
          {estadoLabels[estado]}
        </button>
      ))}
    </div>
  );
}

// ─── Timer Display (días desde recepción) ─────────────────────────────────────
function TimerDisplay({ orden }: { orden: OrdenReparacionDetallada }) {
  const [now] = useState(() => Date.now());
  const activa = !["entregado", "cancelado", "no_reparable"].includes(orden.estado);
  let elapsed = "--";

  if (orden.fechaRecepcion) {
    const inicio = new Date(orden.fechaRecepcion).getTime();
    const diff = Math.floor((now - inicio) / 1000);
    const d = Math.floor(diff / 86400);
    const h = Math.floor((diff % 86400) / 3600);
    elapsed = d > 0 ? `${d}d ${h}h` : `${h}h`;
  }

  return (
    <div className="flex items-center gap-1.5">
      <Clock className="w-3.5 h-3.5" style={{ color: activa ? "var(--color-accent)" : "var(--color-text-muted)" }} />
      <span
        className="text-xs font-medium"
        style={{
          color: activa ? "var(--color-text-secondary)" : "var(--color-text-muted)",
          fontFamily: "var(--font-data)",
        }}
      >
        {elapsed}
      </span>
    </div>
  );
}

// ─── OrdenCard ────────────────────────────────────────────────────────────────
export interface OrdenCardProps {
  orden: OrdenReparacionDetallada;
  userRole: string;
  onOpenDrawer: (orden: OrdenReparacionDetallada) => void;
  onDiagnostico: (orden: OrdenReparacionDetallada) => void;
  onCambiarEstado: (orden: OrdenReparacionDetallada, nuevoEstado: EstadoOrdenReparacion, extra?: { aprobacionPresencial?: boolean }) => Promise<boolean | undefined> | void;
  onEliminar?: (orden: OrdenReparacionDetallada) => void;
  onRefresh: () => void;
}

export function OrdenCard({
  orden,
  userRole,
  onOpenDrawer,
  onDiagnostico,
  onCambiarEstado,
  onEliminar,
  onRefresh,
}: OrdenCardProps) {
  const [phoneMenuOpen, setPhoneMenuOpen] = useState(false);
  const [estadoMenuOpen, setEstadoMenuOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [modalAnticipoOpen, setModalAnticipoOpen] = useState(false);
  const [modalSegundoDiagOpen, setModalSegundoDiagOpen] = useState(false);
  const [modalCancelarOpen, setModalCancelarOpen] = useState(false);
  const moreRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (moreRef.current && !moreRef.current.contains(e.target as Node)) {
        setMoreMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, []);

  const canEdit = ["admin", "super_admin"].includes(userRole);
  const canDelete = userRole === "super_admin";
  const isTerminada = ["entregado", "cancelado", "no_reparable"].includes(orden.estado);

  // Llama al padre para cambiar estado; abre modal WA solo si el cambio fue exitoso
  async function handleEstadoChange(nuevoEstado: EstadoOrdenReparacion, extra?: { aprobacionPresencial?: boolean }) {
    // Cancelar y entregar NUNCA van por el cambio de estado genérico: no devuelve anticipos
    // ni libera piezas (cancelar) y no aplica caja/stock/garantía (entregar).
    if (nuevoEstado === "cancelado") {
      setModalCancelarOpen(true);
      return;
    }
    if (nuevoEstado === "entregado") {
      onOpenDrawer(orden);
      return;
    }
    const result = await onCambiarEstado(orden, nuevoEstado, extra);
    // result === undefined: el padre abrió un modal de confirmación (ej. no reparable) o el cambio quedó en cola sin internet; no se ofrece mensaje aquí.
    // Solo se ofrece aquí cuando el cambio ya quedó guardado (true).
    if (result === true) {
      ofrecerMensajeEstado(orden, nuevoEstado);
    }
  }

  function formatCurrency(n: number) {
    return new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN" }).format(n);
  }

  const totalFotos = orden.imagenesIds?.length || 0;

  return (
    <div
      className="rounded-xl transition-all duration-200 cursor-pointer select-none"
      style={{
        background: orden.esGarantia
          ? "var(--color-warning-bg)"
          : orden.estado === "listo_entrega" || orden.estado === "completado"
            ? "var(--color-success-bg)"
            : orden.estado === "esperando_piezas"
              ? "var(--color-warning-bg)"
              : orden.estado === "cancelado" || orden.estado === "no_reparable"
                ? "var(--color-danger-bg)"
                : orden.estado === "diagnostico" || orden.estado === "presupuesto" || orden.estado === "aprobado"
                  ? "var(--color-info-bg)"
                  : orden.estado === "en_reparacion"
                    ? "var(--color-accent-light)"
                    : "var(--color-bg-surface)",
        border: `1.5px solid ${
          orden.esGarantia ? "var(--color-warning)" :
          orden.estado === "listo_entrega" ? "var(--color-success)" :
          orden.estado === "presupuesto" ? "var(--color-info)" :
          orden.estado === "esperando_piezas" ? "var(--color-warning)" :
          orden.estado === "en_reparacion" ? "var(--color-accent)" :
          orden.estado === "cancelado" || orden.estado === "no_reparable" ? "var(--color-danger)" :
          orden.estado === "entregado" ? "var(--color-border)" :
          "var(--color-border-subtle)"
        }`,
        boxShadow: orden.estado === "listo_entrega" ? "0 0 0 2px var(--color-success)" : "var(--shadow-sm)",
      }}
      onMouseEnter={(e) => {
        (e.currentTarget as HTMLElement).style.boxShadow = "var(--shadow-md)";
        (e.currentTarget as HTMLElement).style.transform = "translateY(-1px)";
      }}
      onMouseLeave={(e) => {
        (e.currentTarget as HTMLElement).style.boxShadow =
          orden.estado === "listo_entrega" ? "0 0 0 2px var(--color-success)" : "var(--shadow-sm)";
        (e.currentTarget as HTMLElement).style.transform = "translateY(0)";
      }}
      onClick={() => onOpenDrawer(orden)}
    >
      {/* ── Header ── */}
      <div className="px-4 pt-4 pb-2 flex items-start justify-between gap-2">
        <div className="flex items-center gap-2 flex-wrap">
          <span
            className="text-sm font-bold tracking-wider"
            style={{ color: "var(--color-text-primary)", fontFamily: "var(--font-mono)" }}
          >
            {orden.folio}
          </span>
          {orden.esGarantia && (
            <span title="Garantía" className="flex items-center gap-1 text-xs font-medium px-1.5 py-0.5 rounded-full" style={{ background: "var(--color-warning-bg)", color: "var(--color-warning-text)", border: "1px solid var(--color-warning)" }}>
              <Shield className="w-3 h-3" /> Garantía
            </span>
          )}
          {(orden.prioridad === "alta" || orden.prioridad === "urgente") && (
            <PrioridadBadge prioridad={orden.prioridad} />
          )}
        </div>

        {/* Estado con dropdown inline */}
        <div className="relative flex-shrink-0" onClick={(e) => e.stopPropagation()}>
          <button
            className="flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium transition-opacity"
            style={{ opacity: 1 }}
            onClick={(e) => {
              e.stopPropagation();
              if (!isTerminada) setEstadoMenuOpen((v) => !v);
            }}
            title={isTerminada ? "Estado final" : "Cambiar estado"}
          >
            <EstadoBadge estado={orden.estado} />
            {!isTerminada && (
              <ChevronDown className="w-3 h-3" style={{ color: "var(--color-text-muted)" }} />
            )}
          </button>
          {estadoMenuOpen && (
            <EstadoSelector
              orden={orden}
              onEstadoChange={(nuevoEstado) => handleEstadoChange(nuevoEstado)}
              onClose={() => setEstadoMenuOpen(false)}
            />
          )}
        </div>
      </div>

      {/* ── Stepper de progreso (clickeable para cambiar estado rápido) ── */}
      <div className="px-4 pb-3" onClick={(e) => e.stopPropagation()}>
        <StepperReparacion
          estado={orden.estado}
          compact
          onCambiarEstado={!isTerminada && canEdit ? handleEstadoChange : undefined}
        />
      </div>

      {/* ── Dispositivo ── */}
      <div className="px-4 pb-2">
        <p className="text-sm font-semibold" style={{ color: "var(--color-text-primary)" }}>
          {orden.marcaDispositivo} {orden.modeloDispositivo}
        </p>
        {orden.imei && (
          <p className="text-xs mt-0.5" style={{ color: "var(--color-text-muted)", fontFamily: "var(--font-mono)" }}>
            {orden.imei}
          </p>
        )}
        {orden.problemaReportado && (
          <p className="text-xs mt-1 line-clamp-2" style={{ color: "var(--color-text-secondary)" }}>
            {orden.problemaReportado}
          </p>
        )}
        {/* F4-B: Badge de diagnóstico capturado */}
        {orden.diagnosticoTecnico && (
          <span
            className="inline-flex items-center gap-1 text-xs px-1.5 py-0.5 rounded-full mt-1"
            style={{ background: "var(--color-success-bg)", color: "var(--color-success-text)" }}
          >
            <CheckCircle2 className="w-2.5 h-2.5" />
            Diagnóstico capturado
          </span>
        )}
        {/* G6: Chips de condición crítica y piezas cotizadas */}
        <CondicionChips orden={orden} />
      </div>

      {/* ── Cliente + Técnico ── */}
      <div className="px-4 pb-3 space-y-1.5">
        {/* Nombre cliente */}
        <div className="flex items-center gap-2">
          <span className="text-sm font-medium" style={{ color: "var(--color-text-primary)" }}>
            {orden.clienteNombre} {orden.clienteApellido || ""}
          </span>
        </div>

        {/* Teléfono con action menu */}
        <div className="relative" onClick={(e) => e.stopPropagation()}>
          <button
            className="flex items-center gap-1.5 text-xs font-medium px-2 py-1 rounded-lg transition-colors"
            style={{
              color: "var(--color-accent)",
              background: "var(--color-accent-light)",
              border: "1px solid transparent",
            }}
            onMouseEnter={(e) => (e.currentTarget.style.border = "1px solid var(--color-accent)")}
            onMouseLeave={(e) => (e.currentTarget.style.border = "1px solid transparent")}
            onClick={(e) => {
              e.stopPropagation();
              setPhoneMenuOpen((v) => !v);
            }}
          >
            <Phone className="w-3 h-3" />
            {orden.clienteTelefono}
          </button>
          {phoneMenuOpen && (
            <PhoneMenu
              telefono={orden.clienteTelefono}
              waHref={generarLinkWhatsApp(orden.clienteTelefono, generarMensajeSeguimiento(orden))}
              onClose={() => setPhoneMenuOpen(false)}
            />
          )}
        </div>

        {/* Técnico asignado */}
        {orden.tecnicoNombre && (
          <div className="flex items-center gap-1.5">
            <Wrench className="w-3 h-3" style={{ color: "var(--color-text-muted)" }} />
            <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>
              {orden.tecnicoNombre}
            </span>
          </div>
        )}
      </div>

      {/* ── Separador ── */}
      <div style={{ height: "1px", background: "var(--color-border-subtle)" }} />

      {/* ── Cotización / Desglose de presupuesto inicial ── */}
      <ResumenCotizacion orden={orden} />

      {/* ── Métricas rápidas ── */}
      <div className="px-4 py-2.5 flex items-center gap-4">
        {/* Timer */}
        <TimerDisplay orden={orden} />

        {/* Fotos */}
        <div className="flex items-center gap-1.5">
          <ImageIcon className="w-3.5 h-3.5" style={{ color: totalFotos > 0 ? "var(--color-info)" : "var(--color-text-muted)" }} />
          <span className="text-xs" style={{ color: totalFotos > 0 ? "var(--color-text-secondary)" : "var(--color-text-muted)" }}>
            {totalFotos > 0 ? `${totalFotos} fotos` : "Sin fotos"}
          </span>
        </div>

        {/* F4-C: Precio all-in al cliente (precio_total), fallback a costo_total */}
        {(() => {
          const precioCliente = orden.presupuestoTotal || orden.costoTotal || 0;
          const tieneDiagnostico = !!orden.diagnosticoTecnico;
          if (precioCliente > 0) {
            return (
              <div
                className="flex items-center gap-1.5 ml-auto"
                title={tieneDiagnostico ? "Precio total al cliente" : "Presupuesto estimado (sin diagnóstico aún)"}
              >
                <DollarSign
                  className="w-3.5 h-3.5"
                  style={{ color: tieneDiagnostico ? "var(--color-success)" : "var(--color-warning-text)" }}
                />
                <span
                  className="text-xs font-semibold"
                  style={{ color: tieneDiagnostico ? "var(--color-success)" : "var(--color-warning-text)", fontFamily: "var(--font-data)" }}
                >
                  {formatCurrency(precioCliente)}
                </span>
                {!tieneDiagnostico && (
                  <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>est.</span>
                )}
              </div>
            );
          }
          return null;
        })()}
      </div>

      {/* ── Ganancia estimada — todos excepto cobrador ── */}
      {userRole !== "cobrador" && (() => {
        const partes = orden.partesReemplazadas ?? [];
        const partesConCosto = partes.filter((p) => p.costoInterno !== undefined);
        if (partesConCosto.length === 0) return null;
        const costoTotal = partes.reduce(
          (sum, p) => sum + ((p.costoInterno ?? 0) + (p.costoEnvio ?? 0)) * p.cantidad,
          0
        );
        const ingreso = orden.presupuestoTotal || orden.costoTotal || 0;
        const ganancia = ingreso - costoTotal;
        return (
          <div className="px-4 pb-2 flex items-center gap-1.5">
            <Banknote className="w-3.5 h-3.5" style={{ color: ganancia >= 0 ? "var(--color-success)" : "var(--color-danger)" }} />
            <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>Ganancia est.:</span>
            <span
              className="text-xs font-semibold font-mono"
              style={{ color: ganancia >= 0 ? "var(--color-success)" : "var(--color-danger)", fontFamily: "var(--font-data)" }}
            >
              {formatCurrency(ganancia)}
            </span>
          </div>
        );
      })()}

      {/* ── Badges de anticipo y piezas ── */}
      {((orden.totalAnticipos ?? 0) > 0 || (orden.piezasPorVerificar ?? 0) > 0 || (orden.piezasEnCamino ?? 0) > 0) && (
        <div className="px-4 pb-2 flex flex-wrap items-center gap-2">
          {(orden.totalAnticipos ?? 0) > 0 && (
            <div className="flex items-center gap-1">
              <Banknote className="w-3.5 h-3.5" style={{ color: "var(--color-success)" }} />
              <span className="text-xs font-medium" style={{ color: "var(--color-success)" }}>
                {formatCurrency(orden.totalAnticipos ?? 0)}
              </span>
            </div>
          )}
          {(orden.piezasPorVerificar ?? 0) > 0 && (
            <div className="flex items-center gap-1 px-2 py-0.5 rounded-full" style={{ background: "var(--color-bg-surface)", border: "1px solid var(--color-warning)" }}>
              <PackageCheck className="w-3 h-3" style={{ color: "var(--color-warning)" }} />
              <span className="text-xs font-medium" style={{ color: "var(--color-warning-text)" }}>
                {orden.piezasPorVerificar} por verificar
              </span>
            </div>
          )}
          {(orden.piezasEnCamino ?? 0) > 0 && (
            <div className="flex items-center gap-1 px-2 py-0.5 rounded-full" style={{ background: "#dbeafe" }}>
              <Truck className="w-3 h-3" style={{ color: "#1d4ed8" }} />
              <span className="text-xs font-medium" style={{ color: "#1d4ed8" }}>
                {orden.piezasEnCamino} en camino
              </span>
            </div>
          )}
        </div>
      )}

      {/* ── Footer con acciones contextuales ── */}
      {!isTerminada && (
        <>
          <div style={{ height: "1px", background: "var(--color-border-subtle)" }} />
          <div className="px-4 py-3 space-y-2" onClick={(e) => e.stopPropagation()}>
            {/* Panel de acciones por estado */}
            <AccionesOrdenPanel
              orden={orden}
              userRole={userRole}
              onCambiarEstado={handleEstadoChange}
              onAbrirDiagnostico={() => onDiagnostico(orden)}
              onAbrirDrawerTab={(_tab) => onOpenDrawer(orden)}
              onNuevoDiagnostico={() => setModalSegundoDiagOpen(true)}
              onRegistrarEntrega={() => onOpenDrawer(orden)}
            />
            <button
              type="button"
              onClick={() => setModalAnticipoOpen(true)}
              className="w-full flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-semibold"
              style={{ color: "var(--color-success-text)", background: "var(--color-success-bg)", border: "1px solid var(--color-success)" }}
            >
              <Banknote className="w-3.5 h-3.5" />
              Registrar anticipo
            </button>

            {/* Menú ⋯ (admin/super_admin) */}
            {(canEdit || canDelete) && (
              <div className="flex justify-end" ref={moreRef}>
                <button
                  className="p-1.5 rounded-lg transition-colors"
                  style={{ color: "var(--color-text-muted)", background: "transparent" }}
                  onMouseEnter={(e) => {
                    (e.currentTarget as HTMLElement).style.background = "var(--color-bg-elevated)";
                    (e.currentTarget as HTMLElement).style.color = "var(--color-text-primary)";
                  }}
                  onMouseLeave={(e) => {
                    (e.currentTarget as HTMLElement).style.background = "transparent";
                    (e.currentTarget as HTMLElement).style.color = "var(--color-text-muted)";
                  }}
                  onClick={(e) => {
                    e.stopPropagation();
                    setMoreMenuOpen((v) => !v);
                  }}
                  title="Más opciones"
                >
                  <MoreVertical className="w-4 h-4" />
                </button>

                {moreMenuOpen && (
                  <div
                    className="absolute z-[200] bottom-10 right-4 rounded-xl overflow-hidden"
                    style={{
                      background: "var(--color-bg-surface)",
                      border: "1px solid var(--color-border)",
                      boxShadow: "var(--shadow-lg)",
                      minWidth: "160px",
                    }}
                  >
                    <button
                      className="flex items-center gap-3 px-4 py-3 text-sm font-medium w-full text-left transition-colors"
                      style={{ color: "var(--color-text-primary)", background: "transparent" }}
                      onMouseEnter={(e) => (e.currentTarget.style.background = "var(--color-bg-elevated)")}
                      onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
                      onClick={(e) => {
                        e.stopPropagation();
                        setMoreMenuOpen(false);
                        onOpenDrawer(orden);
                      }}
                    >
                      <Wrench className="w-4 h-4" style={{ color: "var(--color-text-muted)" }} />
                      Ver detalle completo
                    </button>

                    {canDelete && (
                      <button
                        className="flex items-center gap-3 px-4 py-3 text-sm font-medium w-full text-left transition-colors"
                        style={{ color: "var(--color-danger)", background: "transparent" }}
                        onMouseEnter={(e) => (e.currentTarget.style.background = "var(--color-danger-bg)")}
                        onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
                        onClick={(e) => {
                          e.stopPropagation();
                          setMoreMenuOpen(false);
                          onEliminar?.(orden);
                        }}
                      >
                        🗑️ Eliminar orden
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </>
      )}

      {/* ── Cancelación completa (devuelve anticipos y libera piezas) ── */}
      <ModalCancelacion
        isOpen={modalCancelarOpen}
        onClose={() => setModalCancelarOpen(false)}
        onConfirm={() => {
          setModalCancelarOpen(false);
          onRefresh();
          ofrecerMensajeEstado(orden, "cancelado");
        }}
        folio={orden.folio}
        ordenId={orden.id}
      />

      {/* ── Anticipo directo desde la tarjeta ── */}
      <ModalAgregarAnticipo
        isOpen={modalAnticipoOpen}
        onClose={() => setModalAnticipoOpen(false)}
        ordenId={orden.id}
        ordenFolio={orden.folio}
        saldoPendiente={Math.max(0, (orden.presupuestoTotal || orden.costoTotal || 0) - (orden.totalAnticipos ?? 0))}
        totalOrden={orden.presupuestoTotal || orden.costoTotal || 0}
        esTecnico={userRole === "tecnico"}
        clienteNombre={[orden.clienteNombre, orden.clienteApellido].filter(Boolean).join(" ")}
        clienteTelefono={orden.clienteTelefono}
        equipo={[orden.marcaDispositivo, orden.modeloDispositivo].filter(Boolean).join(" ")}
        enlaceSeguimiento={orden.trackingToken ? `${typeof window !== "undefined" ? window.location.origin : ""}/tracking/${orden.trackingToken}` : null}
        onSuccess={onRefresh}
      />

      {/* ── Modal segundo diagnóstico / nuevo problema ── */}
      <ModalSegundoDiagnostico
        isOpen={modalSegundoDiagOpen}
        onClose={() => setModalSegundoDiagOpen(false)}
        orden={orden}
        onCreado={() => {
          setModalSegundoDiagOpen(false);
          onRefresh();
        }}
        onCancelarTodo={() => {
          setModalSegundoDiagOpen(false);
          handleEstadoChange("cancelado");
        }}
      />
    </div>
  );

}

// ── Sub-componente: Desglose compacto de cotización/diagnóstico ──────────────
function ResumenCotizacion({ orden }: { orden: OrdenReparacionDetallada }) {
  const { user } = useAuth();
  const puedeVerCostosInternos = user?.role !== "cobrador" && !!user;

  const manoDeObra = orden.presupuestoManoDeObra ?? 0;

  // Prioridad: partes reales del diagnóstico > cotización inicial
  const usandoDiagnostico = (orden.partesReemplazadas?.length ?? 0) > 0;
  const partesReales = orden.partesReemplazadas ?? [];
  const piezasCotizacion = orden.piezasCotizacion ?? [];

  const hayPartes = usandoDiagnostico ? partesReales.length > 0 : piezasCotizacion.length > 0;
  const hayManoDeObra = manoDeObra > 0;

  if (!hayPartes && !hayManoDeObra) return null;

  const etiqueta = usandoDiagnostico ? "Diagnóstico" : "Cotización inicial";

  return (
    <div
      className="px-4 py-2 space-y-1"
      style={{ borderBottom: "1px solid var(--color-border-subtle)" }}
    >
      <p className="text-xs font-semibold" style={{ color: "var(--color-text-muted)" }}>
        {etiqueta}
      </p>

      {/* Mano de obra */}
      {hayManoDeObra && (
        <div className="flex items-center justify-between text-xs">
          <div className="flex items-center gap-1.5">
            <Wrench className="w-3 h-3" style={{ color: "var(--color-text-muted)" }} />
            <span style={{ color: "var(--color-text-secondary)" }}>Mano de obra</span>
          </div>
          <span className="font-mono font-medium" style={{ color: "var(--color-text-primary)", fontFamily: "var(--font-data)" }}>
            {formatCurrency(manoDeObra)}
          </span>
        </div>
      )}

      {/* Partes reales del diagnóstico */}
      {usandoDiagnostico && partesReales.map((p, i) => (
        <div key={i}>
          <div className="flex items-center justify-between text-xs gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              {p.productoId ? (
                <Package className="w-3 h-3 flex-shrink-0" style={{ color: "var(--color-accent)" }} />
              ) : (
                <Circle className="w-3 h-3 flex-shrink-0" style={{ color: "var(--color-text-muted)" }} />
              )}
              <span className="truncate" style={{ color: "var(--color-text-secondary)" }}>
                {p.parte}
                {p.cantidad > 1 && (
                  <span style={{ color: "var(--color-text-muted)" }}> ×{p.cantidad}</span>
                )}
              </span>
              {p.productoId && (
                <span
                  className="flex-shrink-0 px-1 py-px rounded"
                  style={{ background: "var(--color-accent-light)", color: "var(--color-accent)", fontSize: 9 }}
                >
                  inv
                </span>
              )}
            </div>
            <span className="font-mono font-medium flex-shrink-0" style={{ color: "var(--color-text-primary)", fontFamily: "var(--font-data)" }}>
              {formatCurrency(p.costo * p.cantidad)}
            </span>
          </div>
          {/* Costos internos — todos excepto cobrador */}
          {puedeVerCostosInternos && (p.costoInterno || p.costoEnvio) && (
            <div className="flex gap-3 ml-4.5 mt-0.5">
              {p.costoInterno ? (
                <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>
                  costo {formatCurrency(p.costoInterno * p.cantidad)}
                </span>
              ) : null}
              {p.costoEnvio ? (
                <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>
                  envío {formatCurrency(p.costoEnvio * p.cantidad)}
                </span>
              ) : null}
            </div>
          )}
        </div>
      ))}

      {/* Piezas de cotización inicial (cuando no hay diagnóstico real) */}
      {!usandoDiagnostico && piezasCotizacion.map((p) => (
        <div key={p.id} className="flex items-center justify-between text-xs gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            {p.productoId ? (
              <Package className="w-3 h-3 flex-shrink-0" style={{ color: "var(--color-accent)" }} />
            ) : (
              <Circle className="w-3 h-3 flex-shrink-0" style={{ color: "var(--color-text-muted)" }} />
            )}
            <span className="truncate" style={{ color: "var(--color-text-secondary)" }}>
              {p.nombre}
              {p.cantidad > 1 && (
                <span style={{ color: "var(--color-text-muted)" }}> ×{p.cantidad}</span>
              )}
            </span>
            {p.productoId && (
              <span
                className="flex-shrink-0 px-1 py-px rounded"
                style={{ background: "var(--color-accent-light)", color: "var(--color-accent)", fontSize: 9 }}
              >
                inv
              </span>
            )}
          </div>
          <span className="font-mono font-medium flex-shrink-0" style={{ color: "var(--color-text-primary)", fontFamily: "var(--font-data)" }}>
            {formatCurrency(p.precioTotal)}
          </span>
        </div>
      ))}
    </div>
  );
}

/** G6: Sub-componente con chips de condición crítica al llegar + piezas cotizadas */
function CondicionChips({ orden }: { orden: OrdenReparacionDetallada }) {
  const cf = orden.condicionesFuncionamiento;
  const piezas = orden.piezasCotizacion;

  const alertas: { label: string; color: string; bg: string }[] = [];

  if (cf?.llegaApagado) alertas.push({ label: "Llegó apagado", color: "var(--color-danger-text)", bg: "var(--color-danger-bg)" });
  if (cf?.estaMojado) alertas.push({ label: "Daño por líquido", color: "var(--color-danger-text)", bg: "var(--color-danger-bg)" });
  if (cf?.bateriaHinchada) alertas.push({ label: "Batería hinchada", color: "var(--color-danger-text)", bg: "var(--color-danger-bg)" });

  // Contar fallas en componentes funcionales
  const camposFuncionales = ["bateria", "pantallaTactil", "camaras", "microfono", "altavoz", "bluetooth", "wifi", "botonEncendido", "botonesVolumen", "sensorHuella", "centroCarga"] as const;
  const numFallas = cf ? camposFuncionales.filter((k) => (cf as unknown as Record<string, string>)[k] === "falla").length : 0;
  if (numFallas > 0) {
    alertas.push({ label: `${numFallas} falla${numFallas > 1 ? "s" : ""} al llegar`, color: "var(--color-warning-text)", bg: "var(--color-warning-bg)" });
  }

  if (alertas.length === 0 && (!piezas || piezas.length === 0)) return null;

  return (
    <div className="flex flex-wrap gap-1 mt-1.5">
      {alertas.map((a, i) => (
        <span
          key={i}
          className="inline-flex items-center gap-1 text-xs px-1.5 py-0.5 rounded-full font-medium"
          style={{ background: a.bg, color: a.color }}
        >
          <AlertTriangle className="w-2.5 h-2.5" />
          {a.label}
        </span>
      ))}
      {piezas && piezas.length > 0 && (
        <span
          className="inline-flex items-center gap-1 text-xs px-1.5 py-0.5 rounded-full font-medium"
          style={{ background: "var(--color-accent-light)", color: "var(--color-accent)" }}
        >
          <Package className="w-2.5 h-2.5" />
          {piezas.length} pieza{piezas.length > 1 ? "s" : ""} cotizada{piezas.length > 1 ? "s" : ""}
        </span>
      )}
    </div>
  );
}
