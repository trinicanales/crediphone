/**
 * Convierte una orden de reparación en la "ficha" que necesita el catálogo de plantillas de WhatsApp.
 * Un solo lugar decide de dónde sale cada dato (total, anticipos, falla, garantía, enlace…).
 */
import type { OrdenReparacion, OrdenReparacionDetallada } from "@/types";
import { diasGarantia, requiereTipoPantalla, sugerirTipoPantalla } from "@/lib/reparaciones/garantia";
import { totalACobrar } from "@/lib/reparaciones/saldo";
import { HORARIO_POR_DEFECTO, type DatosMensaje } from "@/lib/reparaciones/plantillas-whatsapp";

type OrdenMensaje = OrdenReparacion | OrdenReparacionDetallada;

/** Datos del negocio por omisión (coinciden con la configuración actual); el modal los reemplaza con la configuración real. */
export const NEGOCIO_POR_DEFECTO: DatosMensaje["negocio"] = {
  nombre: "CREDIPHONE",
  direccion: "Prol. Gral. Francisco Villa 218A, Col. 5 de Mayo, Durango, Dgo. CP 34304",
  telefono: "618 124 5391",
  horario: HORARIO_POR_DEFECTO,
};

const BASE_PUBLICA = process.env.NEXT_PUBLIC_BASE_URL || "https://crediphone.com.mx";

/** Enlace público de seguimiento: siempre el dominio de producción (no el de la pantalla donde se está). */
export function enlaceSeguimiento(folio: string): string {
  return `${BASE_PUBLICA}/reparacion/${folio}`;
}

/** Texto de garantía según la pantalla instalada (misma regla que el mensaje de "listo" de siempre). */
export function textoGarantia(orden: OrdenMensaje): string {
  const datos = { problema: orden.problemaReportado, diagnostico: orden.diagnosticoTecnico, piezas: orden.piezasCotizacion };
  const tipo = orden.tipoPantalla ?? sugerirTipoPantalla(datos);
  if (tipo) return `${diasGarantia(tipo)} días`;
  if (requiereTipoPantalla(datos)) return "90 días (30 días si la pantalla es Incell)";
  return "90 días";
}

export interface OpcionesDatosMensaje {
  negocio?: Partial<DatosMensaje["negocio"]>;
  nota?: string | null;
  diasEnEstado?: number | null;
  enlace?: string | null;
}

export function datosMensajeDesdeOrden(orden: OrdenMensaje, opciones: OpcionesDatosMensaje = {}): DatosMensaje {
  const o = orden as OrdenReparacionDetallada;
  const nombre = "clienteNombre" in orden
    ? `${o.clienteNombre ?? ""} ${o.clienteApellido ?? ""}`.trim()
    : "";

  const partes = Array.isArray(orden.partesReemplazadas)
    ? orden.partesReemplazadas.map((p) => p.parte).filter(Boolean)
    : [];

  return {
    nombreCliente: nombre,
    marca: orden.marcaDispositivo ?? "",
    modelo: orden.modeloDispositivo ?? "",
    folio: orden.folio,
    falla: orden.problemaReportado,
    diagnostico: orden.diagnosticoTecnico,
    trabajo: partes.length > 0 ? partes.join(", ") : orden.diagnosticoTecnico,
    total: totalACobrar(orden),
    anticipos: Number(o.totalAnticipos ?? 0),
    diasEnEstado: opciones.diasEnEstado ?? null,
    fechaRecepcion: orden.fechaRecepcion,
    fechaEstimada: orden.fechaEstimadaEntrega,
    nota: opciones.nota ?? null,
    garantia: textoGarantia(orden),
    enlace: opciones.enlace ?? enlaceSeguimiento(orden.folio),
    negocio: { ...NEGOCIO_POR_DEFECTO, ...(opciones.negocio ?? {}) },
  };
}
