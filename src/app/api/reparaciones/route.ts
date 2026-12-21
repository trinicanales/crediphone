import { NextResponse } from "next/server";
import {
  getOrdenesReparacion,
  getOrdenesReparacionDetalladas,
  getOrdenesByEstado,
  getOrdenesByTecnico,
  getOrdenesGarantiaActivas,
  createOrdenReparacion,
  searchOrdenes,
  getEstadisticasReparaciones,
  agregarPiezaReparacion,
} from "@/lib/db/reparaciones";
import { getAuthContext } from "@/lib/auth/server";
import { tienePermiso } from "@/lib/permisos";
import { asegurarTrackingToken } from "@/lib/reparaciones/tracking-token";
import { validarAnticiposAlCrear } from "@/lib/reparaciones/anticipos-validacion";
import { notificarResponsablesKassa } from "@/lib/db/notificaciones";
import { createAdminClient } from "@/lib/supabase/admin";
import { guardarVersionPDF } from "@/lib/pdf/versiones-pdf";
import type { EstadoOrdenReparacion } from "@/types";

/**
 * GET /api/reparaciones
 * Obtiene todas las órdenes de reparación con filtros opcionales.
 * - admin/vendedor/cobrador/tecnico: solo su distribuidor
 * - super_admin: todos los distribuidores
 */
export async function GET(request: Request) {
  try {
    const { userId, role, permisosExplicitos, distribuidorId, isSuperAdmin } = await getAuthContext();

    if (!userId) {
      return NextResponse.json(
        { success: false, error: "No autenticado" },
        { status: 401 }
      );
    }
    if (!tienePermiso(role, permisosExplicitos, "reparacion_ver")) {
      return NextResponse.json({ success: false, error: "No tienes permiso para: Ver reparaciones" }, { status: 403 });
    }

    // Todos los roles autenticados pueden ver reparaciones (filtrado por distribuidor)
    if (!role) {
      return NextResponse.json(
        { success: false, error: "Sin permisos para ver reparaciones" },
        { status: 403 }
      );
    }

    const { searchParams } = new URL(request.url);
    const query = searchParams.get("q");
    const estado = searchParams.get("estado");
    const tecnicoId = searchParams.get("tecnico_id");
    const detalladas = searchParams.get("detalladas");
    const garantias = searchParams.get("garantias");
    const stats = searchParams.get("stats");

    // Filtro de distribuidor — super_admin puede pasar X-Distribuidor-Id header para filtrar
    const headerDistId = request.headers.get("X-Distribuidor-Id");
    const filterDistribuidorId = isSuperAdmin
      ? (headerDistId ?? undefined)
      : (distribuidorId ?? undefined);

    // Si se solicitan estadísticas
    if (stats === "true") {
      const estadisticas = await getEstadisticasReparaciones(filterDistribuidorId);
      return NextResponse.json({ success: true, data: estadisticas });
    }

    let ordenes;

    if (query) {
      ordenes = await searchOrdenes(query, filterDistribuidorId);
    } else if (garantias === "true") {
      ordenes = await getOrdenesGarantiaActivas(filterDistribuidorId);
    } else if (tecnicoId) {
      ordenes = await getOrdenesByTecnico(tecnicoId, filterDistribuidorId);
    } else if (estado) {
      ordenes = await getOrdenesByEstado(estado as EstadoOrdenReparacion, filterDistribuidorId);
    } else if (detalladas === "true") {
      ordenes = await getOrdenesReparacionDetalladas(filterDistribuidorId);
    } else {
      ordenes = await getOrdenesReparacion(filterDistribuidorId);
    }

    return NextResponse.json({
      success: true,
      count: ordenes.length,
      data: ordenes,
    });
  } catch (error) {
    console.error("Error en GET /api/reparaciones:", error);
    return NextResponse.json(
      {
        success: false,
        error: "Error al obtener órdenes de reparación",
        message: error instanceof Error ? error.message : "Error desconocido",
      },
      { status: 500 }
    );
  }
}

/**
 * POST /api/reparaciones
 * Crea una nueva orden de reparación.
 * Solo admin y super_admin pueden crear órdenes.
 */
export async function POST(request: Request) {
  try {
    const { userId, role, permisosExplicitos, distribuidorId, isSuperAdmin } = await getAuthContext();

    if (!userId) {
      return NextResponse.json(
        { success: false, error: "No autenticado" },
        { status: 401 }
      );
    }
    if (!tienePermiso(role, permisosExplicitos, "reparacion_crear")) {
      return NextResponse.json({ success: false, error: "No tienes permiso para: Crear reparaciones" }, { status: 403 });
    }

    // Cualquier empleado autenticado puede crear órdenes de servicio (dentro de su distribuidor)
    // super_admin puede crear en cualquier distribuidor
    if (!role) {
      return NextResponse.json(
        { success: false, error: "Sin permisos para crear órdenes de reparación" },
        { status: 403 }
      );
    }

    const body = await request.json();

    // Validaciones básicas
    if (
      !body.clienteId ||
      !body.marcaDispositivo ||
      !body.modeloDispositivo ||
      !body.problemaReportado
    ) {
      return NextResponse.json(
        {
          success: false,
          error: "Campos requeridos faltantes",
          message:
            "clienteId, marcaDispositivo, modeloDispositivo y problemaReportado son obligatorios",
        },
        { status: 400 }
      );
    }

    // Anticipos al crear: su suma no puede pasar del presupuesto de la orden
    {
      const montosAnt: number[] = Array.isArray(body.anticiposData)
        ? body.anticiposData.map((a: { monto?: unknown }) => Number(a?.monto))
        : [];
      const errAnt = validarAnticiposAlCrear(montosAnt, Number(body.presupuestoTotal) || 0);
      if (errAnt) {
        return NextResponse.json({ success: false, error: errAnt.error, message: errAnt.error }, { status: errAnt.status });
      }
    }

    // FOTO OBLIGATORIA: no se crea la orden sin al menos una foto del equipo.
    // Vale una foto ya subida (directa o por QR, validada en la base) o archivos que el formulario
    // sube justo después de crear la orden (el formulario declara cuántos con fotosPendientes).
    {
      const idsFotos: string[] = Array.isArray(body.imagenesIds)
        ? body.imagenesIds.filter((x: unknown): x is string => typeof x === "string" && x.length > 0)
        : [];
      let hayFoto = false;
      if (idsFotos.length > 0) {
        const { count } = await createAdminClient()
          .from("imagenes_reparacion")
          .select("id", { count: "exact", head: true })
          .in("id", idsFotos);
        hayFoto = (count ?? 0) > 0;
      }
      if (!hayFoto && Number(body.fotosPendientes) > 0) hayFoto = true;
      if (!hayFoto) {
        return NextResponse.json(
          {
            success: false,
            error: "La foto del equipo es obligatoria",
            message: "Sube al menos una foto del equipo antes de crear la orden.",
          },
          { status: 400 }
        );
      }
    }

    // Distribuidor del creador (super_admin puede especificarlo en body)
    const filterDistribuidorId = isSuperAdmin
      ? (body.distribuidorId || null)
      : (distribuidorId || null);

    const nuevaOrden = await createOrdenReparacion(
      {
        clienteId: body.clienteId,
        productoId: body.productoId || undefined,
        creditoId: body.creditoId || undefined,
        marcaDispositivo: body.marcaDispositivo,
        modeloDispositivo: body.modeloDispositivo,
        imei: body.imei || undefined,
        numeroSerie: body.numeroSerie || undefined,
        accesoriosEntregados: body.accesoriosEntregados || undefined,
        problemaReportado: body.problemaReportado,
        condicionDispositivo: body.condicionDispositivo || undefined,
        fechaEstimadaEntrega: body.fechaEstimadaEntrega
          ? new Date(body.fechaEstimadaEntrega)
          : undefined,
        prioridad: body.prioridad || "normal",
        notasInternas: body.notasInternas || undefined,
        requiereAprobacion: body.requiereAprobacion ?? true,
        afectaScoring: body.afectaScoring ?? false,
        costoReparacion: body.costoReparacion || 0,
        costoPartes: body.costoPartes || 0,
        partesReemplazadas: body.partesReemplazadas || [],
        // Fase 8B - Campos avanzados
        patronDesbloqueo: body.patronDesbloqueo || undefined,
        passwordDispositivo: body.passwordDispositivo || undefined,
        cuentasDispositivo: body.cuentasDispositivo || undefined,
        condicionesFuncionamiento: body.condicionesFuncionamiento || undefined,
        estadoFisicoDispositivo: body.estadoFisicoDispositivo || undefined,
        deslindesLegales: body.deslindesLegales || undefined,
        firmaCliente: body.firmaCliente || undefined,
        tipoFirma: body.tipoFirma || undefined,
        fechaFirma: body.fechaFirma ? new Date(body.fechaFirma) : undefined,
        imagenesIds: body.imagenesIds || undefined,
        // Fase 8C - Presupuesto simplificado
        presupuestoTotal: body.presupuestoTotal || undefined,
        presupuestoManoDeObra: body.presupuestoManoDeObra || undefined,
        presupuestoPiezas: body.presupuestoPiezas || undefined,
        anticiposData: body.anticiposData || undefined,
        // FASE 54-B - Catálogo de servicios de reparación
        catalogoServicioId: body.catalogoServicioId || undefined,
        // Cargo de cancelación: monto que se retiene si el cliente cancela antes de instalar piezas
        cargoCancelacion: typeof body.cargoCancelacion === "number" ? body.cargoCancelacion : 100,
        // Piezas cotizadas (libres + catálogo) — se persisten en la orden para tracking y PDF
        piezasCotizacion: body.piezasCotizacion || undefined,
      },
      userId,                             // ← userId real del usuario autenticado
      filterDistribuidorId,               // ← distribuidor del usuario
      body.folioPreReservado || null      // ← folio pre-reservado si viene del modal
    );

    // Enlace de seguimiento completo desde que se crea la orden (antes solo nacía al pasar a "presupuesto")
    await asegurarTrackingToken(nuevaOrden.id);

    // ── RESERVAR PIEZAS DEL INVENTARIO ─────────────────────────────────
    // Si el formulario incluyó piezas de cotización con productoId,
    // las insertamos en reparacion_piezas Y descontamos el stock.
    // Esto "aparta" la pieza para que no sea usada en otra reparación.
    const piezasCotizacion: Array<{
      productoId?: string;
      nombre: string;
      cantidad: number;
      precioUnitario: number;
      esLibre?: boolean;
    }> = body.piezasCotizacion ?? [];

    const piezasReservadas: string[] = [];
    const piezasError: string[] = [];

    for (const pieza of piezasCotizacion) {
      // Solo reservar las que tienen productoId (del catálogo con stock)
      if (!pieza.productoId) continue;
      try {
        await agregarPiezaReparacion(
          nuevaOrden.id,
          pieza.productoId,
          pieza.cantidad,
          pieza.precioUnitario,
          userId,
          "Reservada en cotización inicial"
        );
        piezasReservadas.push(pieza.nombre);
      } catch (err) {
        // No bloquear la creación si una pieza no tiene stock suficiente
        piezasError.push(`${pieza.nombre}: ${err instanceof Error ? err.message : "error"}`);
      }
    }
    // ────────────────────────────────────────────────────────────────────

    // ── PDF v1 — cotización inicial (fire-and-forget) ─────────────────────
    guardarVersionPDF(
      nuevaOrden.id,
      nuevaOrden.folio,
      "cotizacion_inicial",
      "PDF generado al crear la orden",
      userId
    ).catch(() => {}); // no bloquea la respuesta
    // ────────────────────────────────────────────────────────────────────

    // ── PEDIDOS AUTOMÁTICOS para piezas sin stock (sin productoId) ────────
    // Si la pieza no tiene productoId (libre o sin inventario), se genera
    // automáticamente un pedido en estado "pendiente" para que el vendedor
    // lo complete con el costo real y foto del comprobante.
    const piezasSinStock = piezasCotizacion.filter((p) => !p.productoId);
    const pedidosAutogenerados: string[] = [];

    if (piezasSinStock.length > 0) {
      const supabase = createAdminClient();
      for (const pieza of piezasSinStock) {
        const { error: pedidoErr } = await supabase
          .from("pedidos_pieza_reparacion")
          .insert({
            orden_id: nuevaOrden.id,
            distribuidor_id: filterDistribuidorId,
            nombre_pieza: pieza.nombre,
            costo_estimado: 0, // Pendiente: el vendedor capturará el costo real
            costo_envio: 0,
            estado: "pendiente",
            creado_por: userId,
            notas: `Auto-generado al crear orden. Precio cliente: $${Number(pieza.precioUnitario).toFixed(2)}. Confirmar costo real con proveedor.`,
            financiado_por: "bolsa",
            monto_de_caja: 0,
          });
        if (!pedidoErr) {
          pedidosAutogenerados.push(pieza.nombre);
        }
      }
    }
    // ────────────────────────────────────────────────────────────────────

    // ── NOTIFICACIONES ────────────────────────────────────────────────────
    const tienePiezasPendientes = pedidosAutogenerados.length > 0;
    const resumenPiezas = tienePiezasPendientes
      ? ` Piezas a pedir: ${pedidosAutogenerados.join(", ")}.`
      : piezasReservadas.length > 0
        ? ` Piezas reservadas: ${piezasReservadas.join(", ")}.`
        : "";

    // Notificación al admin si quien crea es técnico
    if (role === "tecnico") {
      const autoAsignado = nuevaOrden.tecnicoId === userId;
      const alertaAsignacion = autoAsignado
        ? " ⚠️ Auto-asignado al mismo técnico — revisar asignación."
        : "";

      notificarResponsablesKassa({
        distribuidorId: filterDistribuidorId ?? undefined,
        titulo: `📋 Técnico creó orden ${nuevaOrden.folio}`,
        cuerpo: `${nuevaOrden.marcaDispositivo} ${nuevaOrden.modeloDispositivo} — "${body.problemaReportado}"${resumenPiezas}${alertaAsignacion}`,
        url: `/dashboard/reparaciones`,
        tipo: "orden_actualizada",
        ordenId: nuevaOrden.id,
        soloAdmins: true,
      }).catch(() => {});
    }

    // Notificación a vendedores cuando hay piezas por pedir al proveedor
    if (tienePiezasPendientes) {
      notificarResponsablesKassa({
        distribuidorId: filterDistribuidorId ?? undefined,
        titulo: `🔧 Nueva orden ${nuevaOrden.folio} necesita piezas`,
        cuerpo: `${nuevaOrden.marcaDispositivo} ${nuevaOrden.modeloDispositivo}: ${pedidosAutogenerados.join(", ")}. Contactar proveedor y registrar costo real.`,
        url: `/dashboard/reparaciones`,
        tipo: "orden_actualizada",
        ordenId: nuevaOrden.id,
        soloAdmins: false, // incluye vendedores
      }).catch(() => {});
    }
    // ────────────────────────────────────────────────────────────────────

    return NextResponse.json(
      {
        success: true,
        data: nuevaOrden,
        message: `Orden ${nuevaOrden.folio} creada exitosamente`,
        piezasReservadas,
        pedidosAutogenerados,
        piezasError: piezasError.length > 0 ? piezasError : undefined,
      },
      { status: 201 }
    );
  } catch (error) {
    console.error("Error en POST /api/reparaciones:", error);
    return NextResponse.json(
      {
        success: false,
        error: "Error al crear orden de reparación",
        message: error instanceof Error ? error.message : "Error desconocido",
      },
      { status: 500 }
    );
  }
}
