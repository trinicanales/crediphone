/**
 * REGLA ÚNICA del total y el saldo de una orden de reparación.
 *
 * Es la misma que ya usa el servidor al cobrar y entregar (POS, /entregar, página pública y tracking):
 *   total a cobrar = precio_total (lo que paga el cliente) y, si no hay, costo_total (dato histórico).
 *   saldo          = total − anticipos vigentes (pendientes + aplicados; los devueltos no cuentan).
 *
 * `costo_total` por sí solo NUNCA debe mostrarse al cliente ni usarse como total: en varias órdenes
 * es un costo interno distinto del precio (p. ej. precio $2,200 vs costo $1,500).
 */

interface OrdenConTotales {
  presupuestoTotal?: number | string | null;
  costoTotal?: number | string | null;
  totalAnticipos?: number | string | null;
}

const num = (v: unknown): number => {
  const n = typeof v === "string" ? parseFloat(v) : Number(v);
  return Number.isFinite(n) ? n : 0;
};

/** Lo que el cliente paga por el servicio. */
export function totalACobrar(orden: OrdenConTotales): number {
  const precio = num(orden.presupuestoTotal);
  return precio > 0 ? precio : num(orden.costoTotal);
}

/** Lo que falta por pagar (nunca negativo). `anticipos` permite pasar una suma ya calculada. */
export function saldoPendienteOrden(orden: OrdenConTotales, anticipos?: number): number {
  const pagado = anticipos ?? num(orden.totalAnticipos);
  return Math.max(0, totalACobrar(orden) - pagado);
}
