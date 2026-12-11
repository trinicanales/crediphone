import type { createAdminClient } from "@/lib/supabase/admin";

type Admin = ReturnType<typeof createAdminClient>;

export interface ErrorAnticipo {
  status: number;
  error: string;
}

const mxn = (n: number) => n.toLocaleString("es-MX", { style: "currency", currency: "MXN" });

/**
 * Reglas ÚNICAS para registrar un anticipo/cobro parcial sobre una orden existente
 * (las usan Reparaciones y el cobro del POS, para que sean espejo):
 *  - no en órdenes canceladas o ya entregadas
 *  - lo pagado (pendiente + aplicado, sin devueltos) no puede pasar del precio de la orden
 *    (precio_total y, si no hay, costo_total; sin precio aún no se limita)
 *  - opcional: rechaza el mismo monto y forma de pago en la misma orden durante 2 minutos (doble clic)
 * Devuelve null si todo está bien.
 */
export async function validarNuevoAnticipo(
  supabase: Admin,
  p: { ordenId: string; monto: number; tipoPago?: string; revisarDuplicado?: boolean }
): Promise<ErrorAnticipo | null> {
  const { data: orden } = await supabase
    .from("ordenes_reparacion")
    .select("estado, precio_total, costo_total")
    .eq("id", p.ordenId)
    .maybeSingle();
  if (!orden) return { status: 404, error: "Orden no encontrada" };

  if (orden.estado === "cancelado" || orden.estado === "entregado") {
    return {
      status: 409,
      error: `No se pueden registrar anticipos en una orden ${orden.estado === "cancelado" ? "cancelada" : "ya entregada"}.`,
    };
  }

  const precioOrden = Number(orden.precio_total) || Number(orden.costo_total) || 0;
  if (precioOrden > 0) {
    const { data: vigentes } = await supabase
      .from("anticipos_reparacion")
      .select("monto")
      .eq("orden_id", p.ordenId)
      .neq("estado", "devuelto");
    const pagado = (vigentes ?? []).reduce((s: number, a: { monto: unknown }) => s + Number(a.monto || 0), 0);
    const restante = Math.round((precioOrden - pagado) * 100) / 100;
    if (p.monto > restante + 0.005) {
      return {
        status: 409,
        error:
          restante > 0
            ? `El anticipo (${mxn(p.monto)}) pasa del saldo de la orden. Precio ${mxn(precioOrden)}, ya pagado ${mxn(pagado)}; máximo ${mxn(restante)}.`
            : `La orden ya está pagada completa (${mxn(pagado)} de ${mxn(precioOrden)}); no se pueden agregar más anticipos.`,
      };
    }
  }

  if (p.revisarDuplicado && p.tipoPago) {
    const { data: repetido } = await supabase
      .from("anticipos_reparacion")
      .select("id")
      .eq("orden_id", p.ordenId)
      .eq("monto", p.monto)
      .eq("tipo_pago", p.tipoPago)
      .neq("estado", "devuelto")
      .gte("created_at", new Date(Date.now() - 120_000).toISOString())
      .limit(1)
      .maybeSingle();
    if (repetido) {
      return {
        status: 409,
        error: "Este anticipo ya se acaba de registrar (mismo monto y forma de pago). Revisa la lista de anticipos antes de volver a registrarlo.",
      };
    }
  }
  return null;
}

/** Anticipos que se registran al CREAR la orden: su suma no puede pasar del presupuesto (si ya hay uno). */
export function validarAnticiposAlCrear(montos: number[], presupuestoTotal: number): ErrorAnticipo | null {
  const validos = montos.filter((m) => Number.isFinite(m) && m > 0);
  const suma = validos.reduce((s, m) => s + m, 0);
  if (presupuestoTotal > 0 && suma > presupuestoTotal + 0.005) {
    return {
      status: 400,
      error: `Los anticipos (${mxn(suma)}) pasan del precio de la orden (${mxn(presupuestoTotal)}). Ajusta el monto.`,
    };
  }
  return null;
}
