import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { mapPruebaTransferencia, verificarLlave } from "@/lib/prueba-transferencias";

/**
 * SOLO PRUEBAS. Sin sesión: la llave de la página va en el enlace.
 *
 * GET  /api/prueba-transferencias/lista/[llave]  → últimos 100 avisos
 * POST /api/prueba-transferencias/lista/[llave]  → { id, nombre } marca un aviso como revisado
 */

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ llave: string }> }
) {
  const { llave } = await params;
  if (!(await verificarLlave(llave, "pagina"))) {
    return NextResponse.json({ success: false, error: "No autorizado" }, { status: 401 });
  }
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("prueba_transferencias")
    .select("*")
    .order("recibido_at", { ascending: false })
    .limit(100);
  if (error) {
    return NextResponse.json({ success: false, error: "No se pudo leer" }, { status: 500 });
  }
  return NextResponse.json(
    { success: true, data: (data ?? []).map(mapPruebaTransferencia), ahora: new Date().toISOString() },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ llave: string }> }
) {
  const { llave } = await params;
  if (!(await verificarLlave(llave, "pagina"))) {
    return NextResponse.json({ success: false, error: "No autorizado" }, { status: 401 });
  }
  let cuerpo: { id?: string; nombre?: string } = {};
  try {
    cuerpo = await request.json();
  } catch {
    return NextResponse.json({ success: false, error: "Datos inválidos" }, { status: 400 });
  }
  const id = String(cuerpo.id ?? "");
  const nombre = String(cuerpo.nombre ?? "").trim().slice(0, 60);
  if (!UUID_REGEX.test(id) || !nombre) {
    return NextResponse.json({ success: false, error: "Falta el aviso o el nombre" }, { status: 400 });
  }
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("prueba_transferencias")
    .update({ confirmado: true, confirmado_por: nombre, confirmado_at: new Date().toISOString() })
    .eq("id", id)
    .eq("confirmado", false)
    .select("*")
    .maybeSingle();
  if (error) {
    return NextResponse.json({ success: false, error: "No se pudo guardar" }, { status: 500 });
  }
  if (!data) {
    return NextResponse.json({ success: false, error: "Ya estaba revisado" }, { status: 409 });
  }
  return NextResponse.json({ success: true, data: mapPruebaTransferencia(data) });
}
