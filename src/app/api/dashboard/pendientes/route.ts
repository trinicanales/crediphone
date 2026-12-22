/**
 * GET /api/dashboard/pendientes
 * Panel "Pendientes": lo que cada rol puede resolver hoy, calculado en vivo (no son avisos guardados).
 * Un grupo solo aparece si tiene algo pendiente. Cada renglón lleva un enlace de acción.
 *
 * Fase A (2026-12-21). El cobro por almacenaje NO se muestra aquí: espera la validación del abogado (Fase B).
 */
import { NextResponse } from "next/server";
import { getAuthContext } from "@/lib/auth/server";
import { createAdminClient } from "@/lib/supabase/admin";

type Urgencia = "alta" | "media" | "info";

interface Renglon {
  id: string;
  titulo: string;
  detalle: string;
  href: string;
  accion: string;
  /** Si viene, al tocar el renglón se abre la ficha de seguimiento de esa orden. */
  ficha?: { dias: number };
}

interface Grupo {
  id: string;
  titulo: string;
  urgencia: Urgencia;
  total: number;
  renglones: Renglon[];
  verTodoHref?: string;
}

const MAX_RENGLONES = 5;
const ESTADOS_CERRADOS = ["entregado", "cancelado", "no_reparable"];

const dias = (f: string | null | undefined) =>
  f ? Math.floor((Date.now() - new Date(f).getTime()) / 86_400_000) : 0;

const nombre = (c: any) => [c?.nombre, c?.apellido].filter(Boolean).join(" ") || "Cliente";
const linkOrden = (id: string) => `/dashboard/reparaciones?orden=${id}`;

export async function GET() {
  try {
    const { userId, role, distribuidorId, isSuperAdmin } = await getAuthContext();
    if (!userId) return NextResponse.json({ success: false, error: "No autenticado" }, { status: 401 });

    const esAdmin = role === "admin" || role === "super_admin";
    const esVendedor = role === "vendedor";
    const esTecnico = role === "tecnico";
    if (!esAdmin && !esVendedor && !esTecnico) {
      return NextResponse.json({ success: true, data: { grupos: [], total: 0 } });
    }

    const fd = isSuperAdmin ? undefined : distribuidorId ?? undefined;
    const supabase = createAdminClient();
    const grupos: Grupo[] = [];

    // ── 1. Equipos listos sin recoger (admin, vendedor) ─────────────────────
    if (esAdmin || esVendedor) {
      let q = supabase
        .from("ordenes_reparacion")
        .select("id, folio, updated_at, cliente:clientes(nombre, apellido)")
        .eq("estado", "listo_entrega");
      if (fd) q = q.eq("distribuidor_id", fd);
      const { data: listos } = await q;
      const ids = (listos ?? []).map((o: any) => o.id);

      if (ids.length > 0) {
        const [{ data: hist }, { data: recs }] = await Promise.all([
          supabase.from("historial_estado_orden").select("orden_id, created_at")
            .in("orden_id", ids).eq("estado_nuevo", "listo_entrega").order("created_at", { ascending: false }),
          supabase.from("recordatorios_enviados").select("orden_id, enviado_en")
            .in("orden_id", ids).order("enviado_en", { ascending: false }),
        ]);
        const fechaListo = new Map<string, string>();
        for (const h of hist ?? []) if (!fechaListo.has(h.orden_id)) fechaListo.set(h.orden_id, h.created_at);
        const ultimoAviso = new Map<string, string>();
        for (const r of recs ?? []) if (!ultimoAviso.has(r.orden_id)) ultimoAviso.set(r.orden_id, r.enviado_en);

        const filas = (listos ?? []).map((o: any) => {
          const d = dias(fechaListo.get(o.id) ?? o.updated_at);
          const aviso = ultimoAviso.get(o.id);
          const diasAviso = aviso ? dias(aviso) : null;
          return { o, d, diasAviso, sinAvisoReciente: diasAviso === null || diasAviso >= 7 };
        });
        // Solo los que llevan 3+ días y no se han avisado en la última semana
        const pendientes = filas.filter((f) => f.d >= 3 && f.sinAvisoReciente).sort((a, b) => b.d - a.d);
        if (pendientes.length > 0) {
          grupos.push({
            id: "listos_sin_recoger",
            titulo: "Equipos listos que el cliente no ha recogido",
            urgencia: pendientes.some((f) => f.d >= 60) ? "alta" : pendientes.some((f) => f.d >= 15) ? "media" : "info",
            total: pendientes.length,
            verTodoHref: esAdmin ? "/dashboard/almacenaje" : undefined,
            renglones: pendientes.slice(0, MAX_RENGLONES).map((f) => ({
              id: f.o.id,
              titulo: `${f.o.folio} · ${nombre(f.o.cliente)}`,
              detalle: `${f.d} días en tienda · ${f.diasAviso === null ? "nunca se le ha avisado" : `último aviso hace ${f.diasAviso} días`}`,
              href: linkOrden(f.o.id),
              accion: "Avisar al cliente",
              ficha: { dias: f.d },
            })),
          });
        }
      }
    }

    // ── 2. Presupuestos sin respuesta (admin, vendedor) ─────────────────────
    if (esAdmin || esVendedor) {
      let q = supabase
        .from("ordenes_reparacion")
        .select("id, folio, cliente:clientes(nombre, apellido)")
        .eq("estado", "presupuesto");
      if (fd) q = q.eq("distribuidor_id", fd);
      const { data: pres } = await q;
      const ids = (pres ?? []).map((o: any) => o.id);
      if (ids.length > 0) {
        const { data: hist } = await supabase.from("historial_estado_orden").select("orden_id, created_at")
          .in("orden_id", ids).eq("estado_nuevo", "presupuesto").order("created_at", { ascending: false });
        const desde = new Map<string, string>();
        for (const h of hist ?? []) if (!desde.has(h.orden_id)) desde.set(h.orden_id, h.created_at);
        const filas = (pres ?? [])
          .map((o: any) => ({ o, d: dias(desde.get(o.id)) }))
          .filter((f) => f.d >= 2)
          .sort((a, b) => b.d - a.d);
        if (filas.length > 0) {
          grupos.push({
            id: "presupuestos_sin_respuesta",
            titulo: "Presupuestos sin respuesta del cliente",
            urgencia: filas.some((f) => f.d >= 7) ? "alta" : "media",
            total: filas.length,
            renglones: filas.slice(0, MAX_RENGLONES).map((f) => ({
              id: f.o.id,
              titulo: `${f.o.folio} · ${nombre(f.o.cliente)}`,
              detalle: `Presupuesto enviado hace ${f.d} días`,
              href: linkOrden(f.o.id),
              accion: "Reenviar o llamar",
              ficha: { dias: f.d },
            })),
          });
        }
      }
    }

    // ── 3. Servicios sin técnico (admin) ────────────────────────────────────
    if (esAdmin) {
      let q = supabase
        .from("ordenes_reparacion")
        .select("id, folio, estado, fecha_recepcion, cliente:clientes(nombre, apellido)")
        .is("tecnico_id", null)
        .not("estado", "in", `(${ESTADOS_CERRADOS.join(",")})`)
        .order("fecha_recepcion", { ascending: true });
      if (fd) q = q.eq("distribuidor_id", fd);
      const { data: sinTec } = await q;
      if ((sinTec ?? []).length > 0) {
        grupos.push({
          id: "sin_tecnico",
          titulo: "Servicios abiertos sin técnico asignado",
          urgencia: "media",
          total: sinTec!.length,
          renglones: sinTec!.slice(0, MAX_RENGLONES).map((o: any) => ({
            id: o.id,
            titulo: `${o.folio} · ${nombre(o.cliente)}`,
            detalle: `Recibido hace ${dias(o.fecha_recepcion)} días · estado: ${o.estado}`,
            href: linkOrden(o.id),
            accion: "Asignar técnico",
          })),
        });
      }
    }

    // ── 4. Cancelaciones con anticipo por devolver (admin) ──────────────────
    if (esAdmin) {
      let q = supabase
        .from("ordenes_reparacion")
        .select("id, folio, cliente:clientes(nombre, apellido), anticipos:anticipos_reparacion!inner(monto, estado)")
        .eq("estado", "cancelado")
        .eq("anticipos.estado", "pendiente");
      if (fd) q = q.eq("distribuidor_id", fd);
      const { data: canc } = await q;
      if ((canc ?? []).length > 0) {
        grupos.push({
          id: "cancelaciones_con_anticipo",
          titulo: "Cancelaciones con anticipo sin resolver",
          urgencia: "alta",
          total: canc!.length,
          renglones: canc!.slice(0, MAX_RENGLONES).map((o: any) => {
            const monto = (o.anticipos ?? []).reduce((s: number, a: any) => s + Number(a.monto || 0), 0);
            return {
              id: o.id,
              titulo: `${o.folio} · ${nombre(o.cliente)}`,
              detalle: `Anticipo de $${monto.toLocaleString("es-MX")} sigue pendiente`,
              href: linkOrden(o.id),
              accion: "Revisar",
            };
          }),
        });
      }
    }

    // ── 5. Inventario vencido (admin, vendedor) ─────────────────────────────
    if (esAdmin || esVendedor) {
      let q = supabase.from("verificaciones_inventario").select("created_at").order("created_at", { ascending: false }).limit(1);
      if (fd) q = q.eq("distribuidor_id", fd);
      const { data: ult } = await q;
      const d = ult && ult.length > 0 ? dias(ult[0].created_at) : null;
      if (d === null || d >= 7) {
        grupos.push({
          id: "inventario_vencido",
          titulo: "Conteo de inventario pendiente",
          urgencia: d === null || d >= 21 ? "alta" : d >= 14 ? "media" : "info",
          total: 1,
          renglones: [{
            id: "inventario",
            titulo: "Inventario",
            detalle: d === null ? "Nunca se ha hecho un conteo" : `Último conteo hace ${d} días`,
            href: "/dashboard/inventario/verificar",
            accion: "Hacer conteo",
          }],
        });
      }
    }

    // ── 6. Técnico: servicios aprobados por iniciar ─────────────────────────
    if (esTecnico) {
      const { data: aprob } = await supabase
        .from("ordenes_reparacion")
        .select("id, folio, marca_dispositivo, modelo_dispositivo")
        .eq("tecnico_id", userId)
        .eq("estado", "aprobado");
      if ((aprob ?? []).length > 0) {
        grupos.push({
          id: "aprobadas_por_iniciar",
          titulo: "El cliente ya aprobó: listos para reparar",
          urgencia: "media",
          total: aprob!.length,
          renglones: aprob!.slice(0, MAX_RENGLONES).map((o: any) => ({
            id: o.id,
            titulo: o.folio,
            detalle: `${o.marca_dispositivo ?? ""} ${o.modelo_dispositivo ?? ""}`.trim() || "Equipo",
            href: linkOrden(o.id),
            accion: "Iniciar reparación",
          })),
        });
      }
    }

    const orden: Record<Urgencia, number> = { alta: 0, media: 1, info: 2 };
    grupos.sort((a, b) => orden[a.urgencia] - orden[b.urgencia]);
    return NextResponse.json({ success: true, data: { grupos, total: grupos.reduce((s, g) => s + g.total, 0) } });
  } catch (err) {
    console.error("[dashboard/pendientes]", err);
    return NextResponse.json({ success: false, error: "Error interno" }, { status: 500 });
  }
}
