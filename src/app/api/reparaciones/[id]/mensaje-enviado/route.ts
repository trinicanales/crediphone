import { NextResponse } from "next/server";
import { getAuthContext } from "@/lib/auth/server";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * POST /api/reparaciones/[id]/mensaje-enviado
 * Deja constancia de que un empleado abrió WhatsApp con un mensaje para el cliente (modo enlace:
 * no se puede saber si lo envió, solo que lo abrió). Cuenta como "aviso" para el panel de Pendientes.
 * Body: { plantilla: string, diasEnEstado?: number, notas?: string }
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { userId, distribuidorId, isSuperAdmin } = await getAuthContext();
    if (!userId) return NextResponse.json({ success: false, error: "No autenticado" }, { status: 401 });

    const { id } = await params;
    const body = await request.json().catch(() => ({}));
    const plantilla = typeof body.plantilla === "string" ? body.plantilla.trim().slice(0, 60) : "";
    if (!plantilla) return NextResponse.json({ success: false, error: "Falta la plantilla" }, { status: 400 });

    const supabase = createAdminClient();
    let q = supabase.from("ordenes_reparacion").select("id, distribuidor_id").eq("id", id);
    if (!isSuperAdmin && distribuidorId) q = q.eq("distribuidor_id", distribuidorId);
    const { data: orden } = await q.maybeSingle();
    if (!orden) return NextResponse.json({ success: false, error: "Orden no encontrada" }, { status: 404 });

    const dias = Number.isFinite(Number(body.diasEnEstado)) ? Math.round(Number(body.diasEnEstado)) : null;
    const { error } = await supabase.from("recordatorios_enviados").insert({
      orden_id: orden.id,
      distribuidor_id: orden.distribuidor_id,
      tipo: `whatsapp_${plantilla}`,
      dias_transcurridos: dias,
      canal: "whatsapp",
      resultado: "enlace_abierto",
      notas: typeof body.notas === "string" ? body.notas.slice(0, 300) : null,
    });
    if (error) throw error;

    return NextResponse.json({ success: true });
  } catch {
    return NextResponse.json({ success: false, error: "Error interno" }, { status: 500 });
  }
}

/**
 * GET /api/reparaciones/[id]/mensaje-enviado
 * Historial de avisos al cliente (más reciente primero) para la ficha de seguimiento.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { userId, distribuidorId, isSuperAdmin } = await getAuthContext();
    if (!userId) return NextResponse.json({ success: false, error: "No autenticado" }, { status: 401 });
    const { id } = await params;
    const supabase = createAdminClient();
    let q = supabase.from("ordenes_reparacion").select("id").eq("id", id);
    if (!isSuperAdmin && distribuidorId) q = q.eq("distribuidor_id", distribuidorId);
    const { data: orden } = await q.maybeSingle();
    if (!orden) return NextResponse.json({ success: false, error: "Orden no encontrada" }, { status: 404 });
    const { data, error } = await supabase
      .from("recordatorios_enviados")
      .select("id, tipo, canal, resultado, enviado_en, notas")
      .eq("orden_id", orden.id)
      .order("enviado_en", { ascending: false })
      .limit(10);
    if (error) throw error;
    return NextResponse.json({ success: true, data: data ?? [] });
  } catch {
    return NextResponse.json({ success: false, error: "Error interno" }, { status: 500 });
  }
}
