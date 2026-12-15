import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { extraerMonto, sha256Hex, verificarLlave } from "@/lib/prueba-transferencias";

/**
 * POST /api/prueba-transferencias/aviso/[llave]
 * SOLO PRUEBAS. Recibe el aviso que el celular lector (MacroDroid o app propia)
 * copia de la notificación de BanCoppel y lo guarda en prueba_transferencias.
 *
 * Cuerpo (JSON o formulario): { app, titulo, texto, fecha? }
 * Sin sesión: la llave del celular va en el enlace.
 */

const MAX = 2000;

function limpiar(v: unknown): string {
  if (v === null || v === undefined) return "";
  return String(v).slice(0, MAX).trim();
}

async function leerCuerpo(request: Request): Promise<Record<string, unknown>> {
  const tipo = request.headers.get("content-type") ?? "";
  const crudo = (await request.text()).slice(0, 10_000);
  if (tipo.includes("application/x-www-form-urlencoded")) {
    return Object.fromEntries(new URLSearchParams(crudo));
  }
  try {
    const json = JSON.parse(crudo);
    if (json && typeof json === "object") return json as Record<string, unknown>;
  } catch {
    // no era JSON: se guarda como texto plano
  }
  return { texto: crudo };
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ llave: string }> }
) {
  try {
    const { llave } = await params;
    if (!(await verificarLlave(llave, "celular"))) {
      return NextResponse.json({ success: false, error: "No autorizado" }, { status: 401 });
    }

    const cuerpo = await leerCuerpo(request);
    const app = limpiar(cuerpo.app);
    const titulo = limpiar(cuerpo.titulo);
    const texto = limpiar(cuerpo.texto);
    if (!titulo && !texto) {
      return NextResponse.json({ success: false, error: "Aviso vacío" }, { status: 400 });
    }

    const fechaCelular = new Date(limpiar(cuerpo.fecha));
    const avisoAt = Number.isNaN(fechaCelular.getTime()) ? new Date() : fechaCelular;
    const minuto = avisoAt.toISOString().slice(0, 16);
    const claveUnica = await sha256Hex(`${app}|${titulo}|${texto}|${minuto}`);
    const monto = extraerMonto(`${titulo} ${texto}`);

    const supabase = createAdminClient();

    // Si el mismo aviso llega dos veces en el mismo minuto, solo se cuenta la repetición
    const { data: existente } = await supabase
      .from("prueba_transferencias")
      .select("id, repeticiones")
      .eq("clave_unica", claveUnica)
      .maybeSingle();

    if (existente) {
      await supabase
        .from("prueba_transferencias")
        .update({ repeticiones: (existente.repeticiones ?? 1) + 1 })
        .eq("id", existente.id);
      return NextResponse.json({ success: true, duplicado: true, id: existente.id });
    }

    const { data, error } = await supabase
      .from("prueba_transferencias")
      .insert({
        aviso_at: avisoAt.toISOString(),
        app: app || null,
        titulo: titulo || null,
        texto: texto || null,
        monto,
        clave_unica: claveUnica,
      })
      .select("id")
      .single();

    if (error) {
      // Choque de clave por dos avisos casi al mismo tiempo: se trata como repetido
      if (error.code === "23505") {
        return NextResponse.json({ success: true, duplicado: true });
      }
      console.error("prueba-transferencias aviso:", error.message);
      return NextResponse.json({ success: false, error: "No se pudo guardar" }, { status: 500 });
    }

    return NextResponse.json({ success: true, id: data.id, monto });
  } catch (e) {
    console.error("prueba-transferencias aviso:", e);
    return NextResponse.json({ success: false, error: "Error del servidor" }, { status: 500 });
  }
}
