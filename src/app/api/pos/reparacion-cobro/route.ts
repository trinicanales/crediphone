import { NextResponse } from "next/server";
import { getAuthContext } from "@/lib/auth/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getSesionActiva } from "@/lib/db/caja";
import { createTraspasoAnticipo } from "@/lib/db/traspasos";
import { entregarOrdenCompleta } from "@/lib/reparaciones/entrega";
import { validarNuevoAnticipo } from "@/lib/reparaciones/anticipos-validacion";
import { resolverTipoPantalla } from "@/lib/reparaciones/garantia-server";
import type { TipoPago, DesglosePagoMixto, UserRole } from "@/types";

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
      // Sin sesión activa — un anticipo se registra sin caja (con traspaso); la ENTREGA sí exige caja
    }

    const montoNum = parseFloat(monto);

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
    const nuevoTotalAnticipos = totalAnticiposActual + montoNum;
    const nuevoSaldo = Math.max(0, precioTotal - nuevoTotalAnticipos);
    const entregaEsteCobro = tipo === "saldo_final" && nuevoSaldo <= 0;

    // Todo se valida ANTES de registrar dinero (antes se guardaba el cobro y luego se respondía error,
    // y al reintentar el cliente quedaba cobrado dos veces).
    if (entregaEsteCobro) {
      const estadosEntregables = ["listo_entrega", "completado", "aprobado", "en_reparacion"];
      if (!estadosEntregables.includes(orden.estado)) {
        return NextResponse.json({
          success: false,
          error: `No se puede entregar: la orden está en estado "${orden.estado}". Registra el pago como anticipo.`,
        }, { status: 400 });
      }
      // Falta saber la pantalla (garantía) ANTES de tocar dinero
      const pantalla = await resolverTipoPantalla(ordenId, body.tipoPantalla);
      if (pantalla.error) {
        return NextResponse.json({ success: false, error: pantalla.error }, { status: 400 });
      }
      // Igual que en Reparaciones: cobrar el saldo sin caja abierta dejaba el dinero sin registrar
      if (!sesionCajaId) {
        return NextResponse.json({
          success: false,
          error: "Abre tu caja para cobrar el saldo final. Sin caja abierta el dinero no queda registrado.",
        }, { status: 409 });
      }
    }

    // Mismas reglas que el anticipo de Reparaciones: no en canceladas/entregadas, no pasar del precio,
    // y (si no es la entrega, que ya tiene su candado) no registrar dos veces lo mismo por doble clic.
    const errAnticipo = await validarNuevoAnticipo(supabase, {
      ordenId,
      monto: montoNum,
      tipoPago: metodoPago,
      revisarDuplicado: !entregaEsteCobro,
    });
    if (errAnticipo) {
      return NextResponse.json({ success: false, error: errAnticipo.error }, { status: errAnticipo.status });
    }

    let anticipoId: string | undefined;
    let entregado = false;

    if (entregaEsteCobro) {
      // ENTREGA: misma lógica que /api/reparaciones/[id]/entregar (candado + todo o nada)
      const resultado = await entregarOrdenCompleta({
        ordenId,
        folio: orden.folio,
        estadoActual: orden.estado,
        distribuidorId: orden.distribuidor_id || null,
        clienteId: orden.cliente_id || null,
        precioTotal,
        sesionCajaId,
        userId,
        saldoFinal: montoNum,
        metodoPago: metodoPago as TipoPago,
        desgloseMixto: (desgloseMixto as DesglosePagoMixto | null) ?? null,
        origen: "pos",
      });
      if (!resultado.ok) {
        return NextResponse.json(
          { success: false, error: resultado.error, message: resultado.message },
          { status: resultado.status }
        );
      }
      anticipoId = resultado.anticipoSaldoId ?? undefined;
      entregado = true;
    } else {
      // ANTICIPO / abono parcial
      const { data: nuevoAnticipo, error: insertError } = await supabase
        .from("anticipos_reparacion")
        .insert({
          orden_id: ordenId,
          monto: montoNum,
          tipo_pago: metodoPago as TipoPago,
          desglose_mixto: desgloseMixto as DesglosePagoMixto | null,
          recibido_por: userId,
          // estado='pendiente' para que la entrega lo encuentre y aplique
          estado: "pendiente",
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

      anticipoId = nuevoAnticipo?.[0]?.id;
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
        // Todo o nada: si no se puede asentar en caja, se quita el anticipo y se avisa
        const { error: cajaErr } = await supabase.from("caja_movimientos").insert({
          sesion_id: sesionCajaId,
          tipo: tipo === "saldo_final" ? "cobro_reparacion" : "entrada_anticipo",
          monto: montoNum,
          concepto: `${tipo === "saldo_final" ? "Saldo final" : "Anticipo"} reparación ${orden.folio} (${metodoPago})`,
          referencia_id: anticipoId,
          distribuidor_id: orden.distribuidor_id || null,
        });
        if (cajaErr) {
          console.error("No se pudo registrar movimiento en caja; se cancela el anticipo:", cajaErr);
          if (anticipoId) await supabase.from("anticipos_reparacion").delete().eq("id", anticipoId);
          return NextResponse.json(
            { success: false, error: "No se pudo registrar el cobro en caja. No se cobró nada; intenta de nuevo." },
            { status: 500 }
          );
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
            montoRegistrado: montoNum,
          });
        } catch (traspasoErr) {
          // No bloqueamos el flujo; el anticipo ya quedó registrado
          console.error("No se pudo crear traspaso:", traspasoErr);
        }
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
