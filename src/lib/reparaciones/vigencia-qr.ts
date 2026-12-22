/**
 * Vigencia del enlace público por folio (/reparacion/{folio}, el del QR del ticket y del PDF).
 * Una orden CERRADA (entregada, cancelada o no reparable) deja de ser consultable por folio
 * 90 días después de cerrarse. Las órdenes abiertas siguen consultables.
 * Se evalúa en cada consulta (no depende de un cron): el apagado es inmediato y no se puede olvidar.
 */
export const DIAS_VIGENCIA_QR_CERRADA = 90;

const ESTADOS_CERRADOS = ["entregado", "cancelado", "no_reparable"];

/** `fechaCierre`: fecha en que se cerró la orden (entrega, cancelación o dictamen). */
export function enlacePublicoVigente(estado: string, fechaCierre: string | Date | null | undefined): boolean {
  if (!ESTADOS_CERRADOS.includes(estado)) return true;
  if (!fechaCierre) return true; // sin fecha no se puede calcular: no se apaga por error
  const cierre = new Date(fechaCierre).getTime();
  if (Number.isNaN(cierre)) return true;
  return Date.now() - cierre <= DIAS_VIGENCIA_QR_CERRADA * 86_400_000;
}
