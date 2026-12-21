import { NextResponse } from "next/server";
import { getAuthContext } from "@/lib/auth/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { decidirAcceso, type MotivoBloqueo } from "@/lib/auth/acceso";

/**
 * Accesos bloqueados — SOLO super_admin (Trini).
 *
 * GET  → lista las cuentas que hoy no pueden entrar:
 *        - con ficha pero desactivadas o de una tienda inactiva
 *        - cuentas de acceso SIN ficha en `users`
 * POST → { userId, activarTienda? }  reactiva la cuenta:
 *        quita el bloqueo en Supabase Auth y vuelve a poner users.activo = true.
 *        Si su tienda está inactiva hay que confirmar con activarTienda = true.
 */

interface ItemAcceso {
  id: string;
  email: string;
  nombre: string;
  rol: string | null;
  tienda: string | null;
  tiendaActiva: boolean | null;
  motivo: MotivoBloqueo;
  bloqueoSupabase: boolean;
  tieneFicha: boolean;
  ultimoAcceso: string | null;
}

async function soloSuperAdmin() {
  const ctx = await getAuthContext();
  if (!ctx.userId) {
    return { ok: false as const, res: NextResponse.json({ success: false, error: "No autenticado" }, { status: 401 }) };
  }
  if (ctx.role !== "super_admin") {
    return { ok: false as const, res: NextResponse.json({ success: false, error: "Solo el administrador general puede ver o reactivar accesos" }, { status: 403 }) };
  }
  return { ok: true as const, ctx };
}

export async function GET() {
  try {
    const guard = await soloSuperAdmin();
    if (!guard.ok) return guard.res;

    const admin = createAdminClient();

    // 1) Todas las cuentas de acceso (Supabase Auth)
    const authUsers: { id: string; email?: string; banned_until?: string | null; last_sign_in_at?: string | null }[] = [];
    for (let page = 1; page <= 10; page++) {
      const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
      if (error) throw error;
      authUsers.push(...(data.users as typeof authUsers));
      if (data.users.length < 200) break;
    }

    // 2) Todas las fichas con el estado de su tienda
    const { data: fichas, error: errFichas } = await admin
      .from("users")
      .select("id, email, name, role, activo, distribuidor_id, distribuidores(activo, nombre)");
    if (errFichas) throw errFichas;

    const fichaPorId = new Map((fichas ?? []).map((f: any) => [f.id as string, f]));
    const ahora = Date.now();
    const items: ItemAcceso[] = [];

    for (const au of authUsers) {
      const ficha: any = fichaPorId.get(au.id) ?? null;
      const decision = decidirAcceso(ficha);
      const bloqueoSupabase = !!au.banned_until && new Date(au.banned_until).getTime() > ahora;
      if (decision.permitido && !bloqueoSupabase) continue;

      const tienda = ficha ? (Array.isArray(ficha.distribuidores) ? ficha.distribuidores[0] : ficha.distribuidores) : null;
      items.push({
        id: au.id,
        email: ficha?.email ?? au.email ?? "(sin correo)",
        nombre: ficha?.name ?? "(sin ficha)",
        rol: ficha?.role ?? null,
        tienda: tienda?.nombre ?? null,
        tiendaActiva: tienda ? tienda.activo ?? null : null,
        motivo: decision.permitido ? "desactivado" : decision.motivo,
        bloqueoSupabase,
        tieneFicha: !!ficha,
        ultimoAcceso: au.last_sign_in_at ?? null,
      });
    }

    items.sort((a, b) => a.nombre.localeCompare(b.nombre));
    return NextResponse.json({ success: true, data: items });
  } catch (error) {
    console.error("[admin/accesos] GET:", error);
    return NextResponse.json({ success: false, error: "No se pudo leer la lista de accesos" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const guard = await soloSuperAdmin();
    if (!guard.ok) return guard.res;

    const body = await request.json().catch(() => ({}));
    const userId = typeof body.userId === "string" ? body.userId : "";
    const activarTienda = body.activarTienda === true;
    if (!userId) {
      return NextResponse.json({ success: false, error: "Falta la cuenta a reactivar" }, { status: 400 });
    }

    const admin = createAdminClient();

    const { data: au, error: errAu } = await admin.auth.admin.getUserById(userId);
    if (errAu || !au?.user) {
      return NextResponse.json({ success: false, error: "No existe esa cuenta" }, { status: 404 });
    }

    const { data: ficha } = await admin
      .from("users")
      .select("id, role, activo, distribuidor_id, distribuidores(activo, nombre)")
      .eq("id", userId)
      .maybeSingle();

    const f: any = ficha;
    const tienda = f ? (Array.isArray(f.distribuidores) ? f.distribuidores[0] : f.distribuidores) : null;
    const tiendaInactiva = !!f && f.role !== "super_admin" && !!f.distribuidor_id && tienda?.activo !== true;

    if (tiendaInactiva && !activarTienda) {
      return NextResponse.json(
        {
          success: false,
          requiereActivarTienda: true,
          tienda: tienda?.nombre ?? null,
          error: `La tienda "${tienda?.nombre ?? "sin nombre"}" está inactiva. Para que esta cuenta pueda entrar hay que activar también la tienda.`,
        },
        { status: 409 }
      );
    }

    // Primero la tienda (si se pidió), luego la ficha, al final el desbloqueo de Supabase:
    // si algo falla a medias, la cuenta sigue bloqueada (lado seguro).
    if (tiendaInactiva && activarTienda) {
      const { error } = await admin.from("distribuidores").update({ activo: true }).eq("id", f.distribuidor_id);
      if (error) throw error;
    }
    if (f && f.activo === false) {
      const { error } = await admin.from("users").update({ activo: true }).eq("id", userId);
      if (error) throw error;
    }
    const { error: errBan } = await admin.auth.admin.updateUserById(userId, { ban_duration: "none" });
    if (errBan) throw errBan;

    console.log(`[admin/accesos] ${guard.ctx.userId} reactivó la cuenta ${userId}${tiendaInactiva ? " y su tienda" : ""}`);

    return NextResponse.json({
      success: true,
      message: f
        ? "Cuenta reactivada."
        : "Bloqueo quitado, pero esta cuenta no tiene ficha: sigue sin poder entrar hasta darla de alta en Empleados.",
    });
  } catch (error) {
    console.error("[admin/accesos] POST:", error);
    return NextResponse.json({ success: false, error: "No se pudo reactivar la cuenta" }, { status: 500 });
  }
}
