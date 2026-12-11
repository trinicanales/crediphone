import { NextResponse } from "next/server";
import { getAuthContext } from "@/lib/auth/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  addAnticipoReparacion,
  getAnticiposByOrden,
} from "@/lib/db/reparaciones";
import { getSesionActiva } from "@/lib/db/caja";
import { createConfirmacionDeposito } from "@/lib/db/confirmaciones";
import type { TipoPago, DesglosePagoMixto } from "@/types";
import { crearAlertaInterna } from "@/lib/db/alertas";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * GET /api/reparaciones/[id]/anticipos
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { userId, distribuidorId, isSuperAdmin } = await getAuthContext();
    if (!userId) return NextResponse.json({ success: false, error: "No autenticado" }, { status: 401 });

    const { id } = await params;
    if (!UUID_REGEX.test(id)) {
      return NextResponse.json({ success: false, error: "ID inválido" }, { status: 400 });
    }

    // SEGURIDAD: validar que la orden pertenece al distribuidor del usuario
    if (!isSuperAdmin) {
      const supabaseCheck = createAdminClient();
      const { data: chk } = await supabaseCheck.from("ordenes_reparacion").select("distribuidor_id").eq("id", id).single();
      if (!chk || chk.distribuidor_id !== distribuidorId) {
        return NextResponse.json({ success: false, error: "No autorizado" }, { status: 403 });
      }
    }

    const anticipos = await getAnticiposByOrden(id);
    return NextResponse.json({ success: true, data: anticipos });
  } catch (error) {
    return NextResponse.json({ success: false, error: "Error al obtener anticipos", message: error instanceof Error ? error.message : "Error desconocido" }, { status: 500 });
  }
}

/**
 * POST /api/reparaciones/[id]/anticipos
 *
 * Flujo simplificado (rediseño 2026-04-07):
 *
 * EFECTIVO (cualquier rol — técnico, vendedor, admin):
 *   → El dinero entra DIRECTO a la sesión de caja activa del usuario.
 *   → Si no hay sesión activa: anticipo queda registrado sin sesión (pendiente).
 *     Al abrir caja, esos anticipos se asocian automáticamente a la nueva sesión.
 *   → Si quien registra es un TÉCNICO: se envía notificación informativa al admin/vendedor.
 *     No se crea traspaso pendiente — la caja es la fuente de control, no el técnico.
 *
 * TRANSFERENCIA / DEPÓSITO (cualquier rol):
 *   → Se mantiene flujo de confirmación (el banco debe confirmar el movimiento).
 *   → Se crea confirmacion_deposito pendiente de validación del admin.
 *
 * REGLA DE NEGOCIO: Todo el dinero pasa por caja. El técnico no es un nodo de dinero —
 * es un punto de registro. La responsabilidad de la caja es del vendedor/admin.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { userId, role, distribuidorId, isSuperAdmin } = await getAuthContext();
    if (!userId) return NextResponse.json({ success: false, error: "No autenticado" }, { status: 401 });

    const { id } = await params;
    if (!UUID_REGEX.test(id)) {
      return NextResponse.json({ success: false, error: "ID inválido" }, { status: 400 });
    }

    // SEGURIDAD: validar que la orden pertenece al distribuidor del usuario
    if (!isSuperAdmin) {
      const supabaseCheck = createAdminClient();
      const { data: chk } = await supabaseCheck.from("ordenes_reparacion").select("distribuidor_id").eq("id", id).single();
      if (!chk || chk.distribuidor_id !== distribuidorId) {
        return NextResponse.json({ success: false, error: "No autorizado" }, { status: 403 });
      }
    }

    const body = await request.json();

    if (!body.monto || body.monto <= 0) {
      return NextResponse.json({ success: false, error: "El monto debe ser mayor a 0" }, { status: 400 });
    }
    if (!body.tipoPago) {
      return NextResponse.json({ success: false, error: "Tipo de pago requerido" }, { status: 400 });
    }

    const supabase = createAdminClient();

    // No se aceptan anticipos en órdenes canceladas o ya entregadas, ni que lo pagado pase del precio.
    {
      const { data: ordenAnt } = await supabase
        .from("ordenes_reparacion")
        .select("estado, precio_total, costo_total")
        .eq("id", id)
        .maybeSingle();
      if (!ordenAnt) {
        return NextResponse.json({ success: false, error: "Orden no encontrada" }, { status: 404 });
      }
      if (ordenAnt.estado === "cancelado" || ordenAnt.estado === "entregado") {
        return NextResponse.json(
          { success: false, error: `No se pueden registrar anticipos en una orden ${ordenAnt.estado === "cancelado" ? "cancelada" : "ya entregada"}.` },
          { status: 409 }
        );
      }
      // Mismo precio que usa la entrega: precio_total y, si no hay, costo_total. Sin precio aún no se limita.
      const precioOrden = Number(ordenAnt.precio_total) || Number(ordenAnt.costo_total) || 0;
      if (precioOrden > 0) {
        const { data: vigentes } = await supabase
          .from("anticipos_reparacion")
          .select("monto")
          .eq("orden_id", id)
          .neq("estado", "devuelto");
        const pagado = (vigentes ?? []).reduce((s: number, a: { monto: unknown }) => s + Number(a.monto || 0), 0);
        const restante = Math.round((precioOrden - pagado) * 100) / 100;
        if (Number(body.monto) > restante + 0.005) {
          const mxn = (n: number) => n.toLocaleString("es-MX", { style: "currency", currency: "MXN" });
          return NextResponse.json(
            {
              success: false,
              error: restante > 0
                ? `El anticipo (${mxn(Number(body.monto))}) pasa del saldo de la orden. Precio ${mxn(precioOrden)}, ya pagado ${mxn(pagado)}; máximo ${mxn(restante)}.`
                : `La orden ya está pagada completa (${mxn(pagado)} de ${mxn(precioOrden)}); no se pueden agregar más anticipos.`,
            },
            { status: 409 }
          );
        }
      }
    }

    // Anti doble registro (doble clic / reintento): mismo monto y mismo tipo de pago
    // en la misma orden durante los últimos 2 minutos → se rechaza el segundo.
    const { data: repetido } = await supabase
      .from("anticipos_reparacion")
      .select("id")
      .eq("orden_id", id)
      .eq("monto", Number(body.monto))
      .eq("tipo_pago", body.tipoPago)
      .neq("estado", "devuelto")
      .gte("created_at", new Date(Date.now() - 120_000).toISOString())
      .limit(1)
      .maybeSingle();
    if (repetido) {
      return NextResponse.json(
        { success: false, error: "Este anticipo ya se acaba de registrar (mismo monto y forma de pago). Revisa la lista de anticipos antes de volver a registrarlo." },
        { status: 409 }
      );
    }

    // Obtener datos de la orden (folio + cliente)
    const { data: orden } = await supabase
      .from("ordenes_reparacion")
      .select("folio, cliente:clientes(nombre, apellido)")
      .eq("id", id)
      .single();

    const clienteData = orden?.cliente as { nombre?: string; apellido?: string } | null;
    const clienteNombre = clienteData
      ? [clienteData.nombre, clienteData.apellido].filter(Boolean).join(" ")
      : "Cliente";
    const folioOrden = orden?.folio || "Sin folio";

    // ── CASO 1: Transferencia o depósito → confirmación bancaria requerida ──────
    const esDepositoTransferencia =
      body.tipoPago === "transferencia" || body.tipoPago === "deposito";

    if (esDepositoTransferencia) {
      // Registrar anticipo sin sesión (se asienta al confirmar el depósito)
      const anticipo = await addAnticipoReparacion(
        id,
        {
          monto: Number(body.monto),
          tipoPago: body.tipoPago as TipoPago,
          referenciaPago: body.referenciaPago,
          notas: body.notas,
        },
        userId,
        undefined, // sin sesión hasta confirmar
        folioOrden
      );

      // Obtener nombre del registrador para la notificación
      const { data: registrador } = await supabase
        .from("users")
        .select("name")
        .eq("id", userId)
        .single();
      const registradorNombre = registrador?.name || "Empleado";

      const confirmacion = await createConfirmacionDeposito({
        distribuidorId: distribuidorId ?? undefined,
        reparacionId: id,
        anticipoId: anticipo.id,
        monto: Number(body.monto),
        tipoPago: body.tipoPago as "transferencia" | "deposito",
        referenciaBancaria: body.referenciaPago,
        registradoPor: userId,
        folioOrden,
        clienteNombre,
        registradorNombre,
      });

      return NextResponse.json({
        success: true,
        data: anticipo,
        confirmacion,
        message: `Anticipo por ${body.tipoPago} registrado. Pendiente de confirmación del administrador.`,
        requiereConfirmacion: true,
        registradoEnCaja: false,
        linkToken: confirmacion.linkToken,
      });
    }

    // ── CASO 2: Efectivo (cualquier rol) → directo a caja ────────────────────────
    // Buscar sesión activa del usuario actual
    let sesionCajaId: string | undefined;
    let sesionAbierta = false;
    try {
      const sesion = await getSesionActiva(userId);
      if (sesion) {
        sesionCajaId = sesion.id;
        sesionAbierta = true;
      }
    } catch {
      // Sin sesión activa — el anticipo queda pendiente
    }

    // Registrar anticipo (con o sin sesión de caja)
    const anticipo = await addAnticipoReparacion(
      id,
      {
        monto: Number(body.monto),
        tipoPago: body.tipoPago as TipoPago,
        desgloseMixto: body.desgloseMixto as DesglosePagoMixto | undefined,
        referenciaPago: body.referenciaPago,
        notas: body.notas,
      },
      userId,
      sesionCajaId,
      folioOrden
    );

    // Si quien registra es un técnico → enviar notificación informativa al admin/vendedor
    // (sin crear traspaso — el dinero ya está en caja o queda pendiente de sesión)
    if (role === "tecnico") {
      const { data: tecnico } = await supabase.from("users").select("name").eq("id", userId).single();
      await crearAlertaInterna({
        distribuidorId,
        tipo: "anticipo_recibido_tecnico",
        titulo: "💰 Anticipo recibido por técnico",
        mensaje: `${tecnico?.name || "Un técnico"} recibió $${Number(body.monto).toFixed(2)} MXN en efectivo del cliente ${clienteNombre} — Orden ${folioOrden}${sesionAbierta ? " (asentado en caja)" : " (pendiente: sin sesión activa)"}`,
        severidad: "info",
        metadata: {
          orden_id: id,
          folio_orden: folioOrden,
          anticipo_id: anticipo.id,
          tecnico_id: userId,
          monto: Number(body.monto),
          sesion_caja_id: sesionCajaId || null,
          registrado_en_caja: sesionAbierta,
        },
      });
    }

    // Si no hay sesión activa → notificación de anticipo pendiente
    if (!sesionAbierta) {
      const { data: empleado } = await supabase.from("users").select("name").eq("id", userId).single();
      await crearAlertaInterna({
        distribuidorId,
        tipo: "anticipo_sin_sesion",
        titulo: "⚠️ Anticipo pendiente de caja",
        mensaje: `${empleado?.name || "El empleado"} registró un anticipo de $${Number(body.monto).toFixed(2)} MXN para la orden ${folioOrden} (${clienteNombre}) sin sesión de caja activa. Se sumará automáticamente cuando abra su sesión.`,
        severidad: "media",
        metadata: {
          orden_id: id,
          folio_orden: folioOrden,
          anticipo_id: anticipo.id,
          empleado_id: userId,
          monto: Number(body.monto),
        },
      });
    }

    return NextResponse.json({
      success: true,
      data: anticipo,
      message: sesionAbierta
        ? "Anticipo registrado y asentado en caja"
        : "Anticipo registrado. Se sumará a tu caja cuando abras una sesión.",
      requiereConfirmacion: false,
      registradoEnCaja: sesionAbierta,
      sinSesion: !sesionAbierta,
    });

  } catch (error) {
    console.error("Error en POST /api/reparaciones/[id]/anticipos:", error);
    return NextResponse.json({ success: false, error: "Error al registrar anticipo", message: error instanceof Error ? error.message : "Error desconocido" }, { status: 500 });
  }
}
