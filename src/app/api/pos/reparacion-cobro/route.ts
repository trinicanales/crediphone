import { NextResponse } from "next/server";
import { getAuthContext } from "@/lib/auth/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getSesionActiva } from "@/lib/db/caja";
import { createTraspasoAnticipo } from "@/lib/db/traspasos";
import { ejecutarEfectosEntrega } from "@/lib/reparaciones/entrega";
import { resolverTipoPantalla } from "@/lib/reparaciones/garantia-server";
import type { TipoPago, DesglosePagoMixto, UserRole } from "@/types";

/**
 * Ejecuta el flujo completo de entrega después de que el saldo llega a 0 desde POS.
 * Fire-and-forget: no bloquea la respuesta al cliente.
 */
async function ejecutarEntregaCompleta(
  ordenId: string,
  folio: string,
  distribuidorId: string | null,
  clienteId: string | null,
  precioTotal: number,
  sesionCajaId: string | null,
  estadoAnterior: string,
  userId: string
): Promise<void> {
  const supabase = createAdminClient();
  try {
    // 1. Marcar todos los anticipos pendientes como aplicados
    await supabase
      .from("anticipos_reparacion")
      .update({ estado: "aplicado", fecha_aplicado: new Date().toISOString() })
      .eq("orden_id", ordenId)
      .eq("estado", "pendiente");

    // 2-5. Efectos compartidos: bolsa virtual, stock (ambas tablas), puntos, PDF
    const { ingresoNeto } = await ejecutarEfectosEntrega({
      ordenId,
      folio,
      distribuidorId,
      clienteId,
      precioTotal,
      sesionCajaId,
      userId,
    });

    // 6. Registrar historial
    await supabase.from("historial_estado_orden").insert({
      orden_id: ordenId,
      estado_anterior: estadoAnterior,
      estado_nuevo: "entregado",
      comentario: `Equipo entregado. Pagado completamente desde POS. Ingreso neto: $${ingresoNeto.toFixed(2)}`,
      usuario_id: userId,
    });
  } catch (e) {
    console.error("[reparacion-cobro] Error en ejecutarEntregaCompleta:", e);
  }
}

/**
 * POST /api/pos/reparacion-cobro
 *
 * Registra un cobro de reparación (anticipo o saldo final) desde el POS.
 *
 * Body:
 *  - ordenId: UUID de la orden
 *  - tipo: "anticipo" | "saldo_final"
 *  - monto: número
 *  - metodoPago: TipoPago (efectivo, tarjeta, transferencia, deposito)
 *  - desgloseMixto?: DesglosePagoMixto (opcional, para pagos mixtos)
 *
 * Retorna:
 *  - { success: true, nuevoSaldo: number, entregado: boolean }
 */
export async function POST(request: Request) {
  try {
    const { userId, role, distribuidorId, isSuperAdmin } = await getAuthContext();

    if (!userId) {
      return NextResponse.json(
        { success: false, error: "No autenticado" },
        { status: 401 }
      );
    }

    const body = await request.json();
    const { ordenId, tipo, monto, metodoPago, desgloseMixto } = body;

    if (!ordenId || !tipo || !monto || !metodoPago) {
      return NextResponse.json(
        { success: false, error: "Faltan parámetros requeridos" },
        { status: 400 }
      );
    }

    if (tipo !== "anticipo" && tipo !== "saldo_final") {
      return NextResponse.json(
        { success: false, error: "Tipo de cobro inválido" },
        { status: 400 }
      );
    }

    if (parseFloat(monto) <= 0) {
      return NextResponse.json(
        { success: false, error: "El monto debe ser mayor a 0" },
        { status: 400 }
      );
    }

    const supabase = createAdminClient();

    // Obtener datos de la orden con nombre del cliente para el traspaso
    const { data: orden, error: ordenError } = await supabase
      .from("ordenes_reparacion")
      .select(`
        id, folio, estado, cliente_id, costo_total, precio_total, distribuidor_id,
        cliente:clientes(nombre, apellido)
      `)
      .eq("id", ordenId)
      .single();

    if (ordenError || !orden) {
      return NextResponse.json(
        { success: false, error: "Orden no encontrada" },
        { status: 404 }
      );
    }

    // Validar que el usuario pertenece al mismo distribuidor
    if (!isSuperAdmin && orden.distribuidor_id !== distribuidorId) {
      return NextResponse.json(
        { success: false, error: "No tienes permisos en este distribuidor" },
        { status: 403 }
      );
    }

    // Obtener sesión de caja activa
    let sesionCajaId: string | null = null;
    try {
      const sesion = await getSesionActiva(userId);
      sesionCajaId = sesion?.id || null;
    } catch {
      // Sin sesión activa — no hay problema, el anticipo se registra sin caja
    }

    // Obtener total de anticipos existentes (todos los activos, no solo "aplicado")
    const { data: anticiposExistentes } = await supabase
      .from("anticipos_reparacion")
      .select("monto")
      .eq("orden_id", ordenId)
      .neq("estado", "devuelto"); // incluye pendiente + aplicado, excluye devuelto

    const totalAnticiposActual = anticiposExistentes
      ? anticiposExistentes.reduce((sum: number, a: any) => sum + parseFloat(a.monto || 0), 0)
      : 0;

    // C3 fix: cobrar sobre precio_total (lo que el cliente paga), no costo_total (costo interno)
    const precioTotal = parseFloat(orden.precio_total || orden.costo_total || 0);
    const nuevoTotalAnticipos = totalAnticiposActual + parseFloat(monto);
    const nuevoSaldo = Math.max(0, precioTotal - nuevoTotalAnticipos);

    // Se valida ANTES de registrar el dinero: antes se guardaba el cobro y luego se respondía error,
    // y al reintentar el cliente quedaba cobrado dos veces.
    const estadosEntregables = ["listo_entrega", "completado", "aprobado", "en_reparacion"];
    if (tipo === "saldo_final" && nuevoSaldo <= 0 && !estadosEntregables.includes(orden.estado)) {
      return NextResponse.json({
        success: false,
        error: `No se puede entregar: la orden está en estado "${orden.estado}". Registra el pago como anticipo.`,
      }, { status: 400 });
    }

    // Si este cobro entrega el equipo, falta saber la pantalla (garantía) ANTES de tocar dinero
    if (tipo === "saldo_final" && nuevoSaldo <= 0) {
      const pantalla = await resolverTipoPantalla(ordenId, body.tipoPantalla);
      if (pantalla.error) {
        return NextResponse.json({ success: false, error: pantalla.error }, { status: 400 });
      }
    }

    // Crear anticipo
    const { data: nuevoAnticipo, error: insertError } = await supabase
      .from("anticipos_reparacion")
      .insert({
        orden_id: ordenId,
        monto: parseFloat(monto),
        tipo_pago: metodoPago as TipoPago,
        desglose_mixto: desgloseMixto as DesglosePagoMixto | null,
        recibido_por: userId,
        // C3 fix: estado='pendiente' para que /entregar los encuentre y aplique correctamente
        estado: "pendiente",
        // C2 fix: nombre canónico sesion_caja_id (no caja_sesion_id)
        sesion_caja_id: sesionCajaId,
        creado_por: userId,
        created_at: new Date().toISOString(),
      })
      .select("id");

    if (insertError) {
      console.error("Error al insertar anticipo:", insertError);
      return NextResponse.json(
        { success: false, error: "Error al registrar anticipo" },
        { status: 500 }
      );
    }

    const anticipoId = nuevoAnticipo?.[0]?.id;
    const clienteRow = orden.cliente as { nombre?: string; apellido?: string } | null;
    const clienteNombre = clienteRow
      ? `${clienteRow.nombre || ""} ${clienteRow.apellido || ""}`.trim()
      : "Cliente";

    // Determinar si el pago incluye efectivo físico (requiere traspaso sin caja)
    const incluyeEfectivo =
      metodoPago === "efectivo" ||
      (metodoPago === "mixto" &&
        desgloseMixto &&
        (parseFloat(desgloseMixto.efectivo || 0) > 0));

    if (sesionCajaId) {
      // HAY sesión activa → registrar entrada en caja_movimientos para auditoría
      try {
        await supabase.from("caja_movimientos").insert({
          sesion_id: sesionCajaId,
          tipo: tipo === "saldo_final" ? "cobro_reparacion" : "entrada_anticipo",
          monto: parseFloat(monto),
          concepto: `${tipo === "saldo_final" ? "Saldo final" : "Anticipo"} reparación ${orden.folio} (${metodoPago})`,
          referencia_id: anticipoId,
          distribuidor_id: orden.distribuidor_id || null,
        });
      } catch (cajaErr) {
        // No bloqueamos el flujo si falla el movimiento de caja
        console.error("No se pudo registrar movimiento en caja:", cajaErr);
      }
    } else if (incluyeEfectivo && anticipoId) {
      // SIN sesión y con efectivo → crear traspaso para auditoría y notificación
      try {
        await createTraspasoAnticipo({
          distribuidorId: orden.distribuidor_id || undefined,
          reparacionId: ordenId,
          anticipoId,
          tecnicoId: userId, // quién tiene el dinero
          creadoPorRol: (role ?? "vendedor") as UserRole,
          folioOrden: orden.folio,
          clienteNombre,
          montoRegistrado: parseFloat(monto),
        });
      } catch (traspasoErr) {
        // No bloqueamos el flujo; el anticipo ya quedó registrado
        console.error("No se pudo crear traspaso:", traspasoErr);
      }
    }

    // Si es saldo final y el nuevo saldo es 0 o negativo, marcar como entregado + flujo completo
    let entregado = false;
    if (tipo === "saldo_final" && nuevoSaldo <= 0) {
      const estadoAnterior = orden.estado || "listo_entrega";
      const { error: updateError } = await supabase
        .from("ordenes_reparacion")
        .update({
          estado: "entregado",
          // BUG-ENTREGA-001 (2026-07-23): la columna real en Supabase es "fecha_entregado",
          // NO "fecha_entrega" (esa columna no existe). El nombre incorrecto hacía que este
          // UPDATE fallara en silencio y la orden se quedara atorada en "listo_entrega"
          // (47 órdenes afectadas). Verificado contra Supabase en vivo — no confiar en
          // docs/memoria locales para nombres de columnas, siempre confirmar con MCP.
          fecha_entregado: new Date().toISOString(),
          fecha_entrega: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq("id", ordenId);

      if (updateError) {
        console.error("Error al marcar como entregada:", updateError);
      } else {
        entregado = true;
        // P2: Ejecutar flujo completo de entrega (bolsa virtual, stock, puntos, historial)
        // Se espera a que termine: en Cloudflare Workers lo que queda sin esperar se corta al responder
        // (anticipos sin aplicar, sin bolsa virtual, sin garantía). ejecutarEntregaCompleta ya atrapa sus errores.
        await ejecutarEntregaCompleta(
          ordenId,
          orden.folio,
          orden.distribuidor_id || null,
          orden.cliente_id || null,
          precioTotal,
          sesionCajaId,
          estadoAnterior,
          userId
        );
      }
    }

    return NextResponse.json({
      success: true,
      data: {
        anticipoId,
        nuevoSaldo: Math.max(0, nuevoSaldo),
        entregado,
      },
    });
  } catch (error) {
    console.error("Error en POST /api/pos/reparacion-cobro:", error);
    return NextResponse.json(
      { success: false, error: "Error interno del servidor" },
      { status: 500 }
    );
  }
}
