import { createAdminClient } from "@/lib/supabase/admin";
import { guardarVersionPDF } from "@/lib/pdf/versiones-pdf";
import {
  createGarantia,
  getGarantiaByOrden,
  aplicarAnticiposOrden,
  revertirAplicacionAnticipos,
  type ResultadoAplicacionAnticipos,
} from "@/lib/db/reparaciones";
import type { TipoPago, DesglosePagoMixto } from "@/types";
import { diasGarantia, type TipoPantalla } from "@/lib/reparaciones/garantia";

export interface EfectosEntregaParams {
  ordenId: string;
  folio: string;
  distribuidorId: string | null;
  clienteId: string | null;
  precioTotal: number;
  sesionCajaId: string | null;
  userId: string;
}

export interface EfectosEntregaResultado {
  costosPiezas: number;
  montoCajaAdvanced: number;
  ingresoNeto: number;
}

/**
 * Efectos compartidos al entregar una orden de reparación (después de que el
 * pago quedó completo y ANTES/DESPUÉS de marcar estado="entregado", según el caller):
 *  - Calcula ingreso neto (precio_total - costos de piezas pedidas al proveedor)
 *  - Registra movimientos en bolsa virtual (reembolso a caja si aplica + ingreso neto)
 *  - Descuenta stock real de piezas reservadas en `reparacion_piezas` (apartadas al
 *    agregarlas a la orden) Y piezas de catálogo instaladas vía `pedidos_pieza_reparacion`
 *    — ambas fuentes, para no dejar reservas de stock huérfanas
 *  - Acumula puntos de lealtad del cliente
 *  - Genera el PDF de acuse de entrega (fire-and-forget)
 *
 * Unifica lo que antes vivía duplicado en `pos/reparacion-cobro/route.ts` y
 * `reparaciones/[id]/entregar/route.ts` — ya habían divergido: la versión de POS
 * consumía stock de dos tablas (`reparacion_piezas` + `pedidos_pieza_reparacion`),
 * la del botón directo "Entregar" solo de una (`pedidos_pieza_reparacion`), lo que
 * podía dejar piezas apartadas sin liberar según la vía usada para entregar.
 *
 * NO maneja: marcar anticipos como aplicados, registrar el pago en caja, cambiar
 * el estado de la orden, ni el registro en `historial_estado_orden` — cada caller
 * mantiene esa lógica porque difiere legítimamente entre flujos (pago incremental
 * vía POS vs. liquidación única al entregar).
 */
export async function ejecutarEfectosEntrega(
  params: EfectosEntregaParams
): Promise<EfectosEntregaResultado> {
  const { ordenId, folio, distribuidorId, clienteId, precioTotal, sesionCajaId, userId } = params;
  const supabase = createAdminClient();

  // 0. Al entregar: (a) las solicitudes de cambio de precio abiertas ya no tienen sentido → se cierran;
  //    (b) el enlace de seguimiento no debe vencer antes que la garantía (máx. 90 días + margen).
  try {
    const ahoraISO = new Date().toISOString();
    await supabase
      .from("solicitudes_cambio_precio")
      .update({ estado: "cerrado", revisado_at: ahoraISO })
      .eq("orden_id", ordenId)
      .eq("estado", "pendiente");

    const minimoVence = new Date(Date.now() + 120 * 86_400_000).toISOString();
    await supabase
      .from("tracking_tokens")
      .update({ expires_at: minimoVence })
      .eq("orden_id", ordenId)
      .lt("expires_at", minimoVence);
  } catch (e) {
    console.error("[entrega] No se pudo cerrar solicitudes de precio / alargar enlace (no bloquea):", e);
  }

  // 1. Calcular costos de piezas para ingreso neto
  const { data: pedidosPieza } = await supabase
    .from("pedidos_pieza_reparacion")
    .select("costo_estimado, costo_envio, monto_de_caja, estado")
    .eq("orden_id", ordenId)
    .neq("estado", "cancelada");

  const costosPiezas = (pedidosPieza || []).reduce(
    (sum: number, p: any) => sum + Number(p.costo_estimado || 0) + Number(p.costo_envio || 0),
    0
  );
  const montoCajaAdvanced = (pedidosPieza || []).reduce(
    (sum: number, p: any) => sum + Number(p.monto_de_caja || 0),
    0
  );
  const ingresoNeto = Math.max(0, precioTotal - costosPiezas);

  // 2. Registrar movimientos en bolsa virtual
  const movimientosBolsa: any[] = [];
  if (montoCajaAdvanced > 0) {
    movimientosBolsa.push({
      orden_id: ordenId,
      distribuidor_id: distribuidorId,
      tipo: "reembolso_caja",
      monto: montoCajaAdvanced,
      concepto: `Reembolso a caja: adelanto por piezas $${montoCajaAdvanced.toFixed(2)}`,
      sesion_caja_id: sesionCajaId,
      registrado_por: userId,
    });
  }
  movimientosBolsa.push({
    orden_id: ordenId,
    distribuidor_id: distribuidorId,
    tipo: "ingreso_caja",
    monto: ingresoNeto,
    concepto: `Ingreso neto: precio $${precioTotal.toFixed(2)} - costos piezas $${costosPiezas.toFixed(2)}`,
    sesion_caja_id: sesionCajaId,
    registrado_por: userId,
  });
  await supabase.from("movimientos_bolsa_virtual").insert(movimientosBolsa);

  // 3a. Consumir stock de piezas reservadas en reparacion_piezas (apartadas al agregarlas)
  const { data: piezasApartadas } = await supabase
    .from("reparacion_piezas")
    .select("producto_id, nombre_pieza, cantidad")
    .eq("orden_id", ordenId)
    .not("producto_id", "is", null);

  for (const pieza of piezasApartadas || []) {
    const { data: prodAp } = await supabase
      .from("productos")
      .select("stock, stock_apartado")
      .eq("id", pieza.producto_id)
      .single();
    if (!prodAp) continue;
    const nuevoStock = Math.max(0, (prodAp.stock ?? 0) - pieza.cantidad);
    const nuevoApartado = Math.max(0, (prodAp.stock_apartado ?? 0) - pieza.cantidad);
    await supabase
      .from("productos")
      .update({ stock: nuevoStock, stock_apartado: nuevoApartado })
      .eq("id", pieza.producto_id);
    await supabase.from("movimientos_stock").insert({
      producto_id: pieza.producto_id,
      distribuidor_id: distribuidorId,
      tipo: "uso_reparacion",
      cantidad: -pieza.cantidad,
      stock_antes: prodAp.stock ?? 0,
      stock_despues: nuevoStock,
      referencia_id: ordenId,
      referencia_tipo: "orden_reparacion",
      referencia_folio: folio,
      registrado_por: userId,
      notas: `Pieza "${pieza.nombre_pieza}" consumida al entregar ${folio}`,
    });
  }

  // 3b. Descontar stock de piezas del catálogo instaladas (pedidos_pieza_reparacion)
  const { data: piezasCatalogo } = await supabase
    .from("pedidos_pieza_reparacion")
    .select("id, producto_id, nombre_pieza")
    .eq("orden_id", ordenId)
    .not("producto_id", "is", null)
    .in("estado", ["instalada", "verificada_ok"]);

  for (const pieza of piezasCatalogo || []) {
    const { data: prod } = await supabase
      .from("productos")
      .select("stock")
      .eq("id", pieza.producto_id)
      .single();
    if (!prod) continue;
    const stockAntes = Number(prod.stock ?? 0);
    const stockDespues = Math.max(0, stockAntes - 1);
    await supabase.from("productos").update({ stock: stockDespues }).eq("id", pieza.producto_id);
    await supabase.from("movimientos_stock").insert({
      producto_id: pieza.producto_id,
      distribuidor_id: distribuidorId,
      tipo: "uso_reparacion",
      cantidad: -1,
      stock_antes: stockAntes,
      stock_despues: stockDespues,
      referencia_id: ordenId,
      referencia_tipo: "orden_reparacion",
      referencia_folio: folio,
      registrado_por: userId,
      notas: `Pieza "${pieza.nombre_pieza}" instalada en ${folio}`,
    });
  }

  // 4. Acumular puntos de lealtad
  if (clienteId && precioTotal > 0) {
    import("@/lib/db/puntos").then(({ acumularPuntos }) =>
      acumularPuntos({
        clienteId,
        distribuidorId: distribuidorId ?? undefined,
        monto: precioTotal,
        referenciaId: ordenId,
        referenciaTipo: "reparacion",
        descripcion: `Reparación ${folio} — $${precioTotal.toFixed(2)}`,
      })
    ).catch(() => {});
  }

  // 5. PDF de acuse de entrega (fire-and-forget)
  guardarVersionPDF(
    ordenId,
    folio,
    "entrega",
    `Acuse de entrega. Ingreso neto: $${ingresoNeto.toFixed(2)}`,
    userId
  ).catch(() => {});

  // 6. Garantía automática — 90 días; 30 si la pantalla es Incell (lib/reparaciones/garantia.ts).
  // Idempotente: si la orden ya tiene garantía (p.ej. reintento de entrega) no duplica.
  try {
    const garantiaExistente = await getGarantiaByOrden(ordenId);
    if (!garantiaExistente) {
      // Los días dependen de la pantalla instalada (se pregunta al entregar)
      const { data: fila } = await supabase.from("ordenes_reparacion").select("tipo_pantalla").eq("id", ordenId).single();
      const tipoPantalla = (fila?.tipo_pantalla ?? null) as TipoPantalla | null;
      await createGarantia(ordenId, {
        tipoGarantia: "garantia_pieza",
        diasGarantia: diasGarantia(tipoPantalla),
        notas: tipoPantalla === "incell" ? "Pantalla Incell (30 días)" : undefined,
      });
    }
  } catch (e) {
    console.error(`[entrega] Error al crear garantía automática para ${folio}:`, e);
  }

  return { costosPiezas, montoCajaAdvanced, ingresoNeto };
}

export interface EntregaCompletaParams {
  ordenId: string;
  folio: string;
  /** Estado en el que se leyó la orden: el candado solo prospera si sigue así. */
  estadoActual: string;
  distribuidorId: string | null;
  clienteId: string | null;
  precioTotal: number;
  sesionCajaId: string | null;
  userId: string;
  /** Dinero que se cobra ahora para liquidar (0 si los anticipos ya cubren todo). */
  saldoFinal: number;
  metodoPago: TipoPago;
  desgloseMixto?: DesglosePagoMixto | null;
  origen: "reparaciones" | "pos";
}

export type EntregaCompletaResultado =
  | {
      ok: true;
      costosPiezas: number;
      montoCajaAdvanced: number;
      ingresoNeto: number;
      /** Id del anticipo con que quedó registrado el saldo final (null si no hubo saldo). */
      anticipoSaldoId: string | null;
    }
  | { ok: false; status: number; error: string; message?: string };

/**
 * ENTREGA ÚNICA de una orden de reparación — la usan Reparaciones (/entregar) y el cobro del POS
 * (/pos/reparacion-cobro) para que sean espejo.
 *  1. CANDADO: la orden solo pasa a "entregado" si sigue en `estadoActual`; con dos peticiones a la vez
 *     solo una gana, la otra recibe 409 y no cobra nada.
 *  2. TODO O NADA: anticipos → aplicados, saldo final y movimiento de caja, efectos (bolsa, stock, puntos,
 *     garantía). Si el dinero falla, se deshace y la orden vuelve a su estado anterior.
 *  3. Historial.
 */
export async function entregarOrdenCompleta(p: EntregaCompletaParams): Promise<EntregaCompletaResultado> {
  const supabase = createAdminClient();
  const ahoraISO = new Date().toISOString();

  const { data: reclamada, error: estadoError } = await supabase
    .from("ordenes_reparacion")
    .update({ estado: "entregado", fecha_entregado: ahoraISO, fecha_entrega: ahoraISO, updated_at: ahoraISO })
    .eq("id", p.ordenId)
    .eq("estado", p.estadoActual)
    .select("id");
  if (estadoError) {
    console.error("Error al marcar entregada:", estadoError);
    return { ok: false, status: 500, error: "No se pudo marcar la orden como entregada", message: estadoError.message };
  }
  if (!reclamada || reclamada.length === 0) {
    return {
      ok: false,
      status: 409,
      error: "Esta orden ya fue entregada o cambió de estado. Actualiza la pantalla antes de cobrar de nuevo.",
    };
  }

  let aplicado: ResultadoAplicacionAnticipos | null = null;
  try {
    aplicado = await aplicarAnticiposOrden(
      p.ordenId,
      p.folio,
      p.sesionCajaId ?? undefined,
      p.saldoFinal,
      p.metodoPago,
      p.userId,
      { distribuidorId: p.distribuidorId, desgloseMixto: p.desgloseMixto ?? null }
    );

    const efectos = await ejecutarEfectosEntrega({
      ordenId: p.ordenId,
      folio: p.folio,
      distribuidorId: p.distribuidorId,
      clienteId: p.clienteId,
      precioTotal: p.precioTotal,
      sesionCajaId: p.sesionCajaId,
      userId: p.userId,
    });

    await supabase.from("historial_estado_orden").insert({
      orden_id: p.ordenId,
      estado_anterior: p.estadoActual,
      estado_nuevo: "entregado",
      comentario:
        (p.saldoFinal > 0
          ? `Equipo entregado. Saldo cobrado: $${p.saldoFinal.toFixed(2)} (${p.metodoPago}).`
          : "Equipo entregado. Pagado completamente con anticipo(s).") +
        (p.origen === "pos" ? " Desde POS." : "") +
        ` Ingreso neto: $${efectos.ingresoNeto.toFixed(2)}`,
      usuario_id: p.userId,
    });

    // Términos y Condiciones 7.5: las contraseñas, patrones y cuentas del equipo se eliminan al entregar.
    // Va al FINAL (después de todo lo que puede fallar). Si falla el borrado NO se revierte la entrega:
    // se registra el error para revisarlo a mano. Una garantía posterior crea una orden nueva donde se piden otra vez.
    const { error: borradoError } = await supabase
      .from("ordenes_reparacion")
      .update({ patron_desbloqueo: null, password_dispositivo: null, cuentas_dispositivo: [] })
      .eq("id", p.ordenId);
    if (borradoError) console.error(`[entrega] No se pudieron borrar las credenciales del equipo de ${p.folio}:`, borradoError.message);

    return {
      ok: true,
      costosPiezas: efectos.costosPiezas,
      montoCajaAdvanced: efectos.montoCajaAdvanced,
      ingresoNeto: efectos.ingresoNeto,
      anticipoSaldoId: aplicado.saldoAnticipoId,
    };
  } catch (e) {
    console.error("[entrega] Falló la entrega; se deshace:", e);
    if (aplicado) await revertirAplicacionAnticipos(aplicado);
    await supabase
      .from("ordenes_reparacion")
      .update({ estado: p.estadoActual, fecha_entregado: null, fecha_entrega: null, updated_at: new Date().toISOString() })
      .eq("id", p.ordenId)
      .eq("estado", "entregado");
    return {
      ok: false,
      status: 500,
      error: "No se pudo completar la entrega. No se cobró nada y la orden sigue como estaba. Intenta de nuevo.",
      message: e instanceof Error ? e.message : "Error desconocido",
    };
  }
}
