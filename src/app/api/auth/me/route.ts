import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getAuthContext } from "@/lib/auth/server";
import { permisosEfectivos } from "@/lib/permisos";
import { decidirAcceso, leerFilaAcceso, MENSAJE_ACCESO_BLOQUEADO } from "@/lib/auth/acceso";

export async function GET() {
  try {
    // Paso 1: verificar sesión con client normal
    const supabase = await createClient();
    const {
      data: { user: authUser },
    } = await supabase.auth.getUser();

    if (!authUser) {
      return NextResponse.json({ success: false, user: null });
    }

    // Paso 2: leer public.users con adminClient para bypassear RLS
    // (igual que getAuthContext — evita que RLS devuelva null y force role=vendedor)
    const adminClient = createAdminClient();
    const { fila: userData, errorLectura } = await leerFilaAcceso(adminClient, authUser.id);

    if (errorLectura) {
      // La base falló: no es un bloqueo, el navegador NO debe cerrar la sesión.
      return NextResponse.json({ success: false, user: null, error: "No se pudo verificar tu acceso. Intenta de nuevo." }, { status: 500 });
    }

    // Misma regla que getAuthContext: sin ficha, desactivado, sin tienda o tienda inactiva.
    const acceso = decidirAcceso(userData);
    if (!acceso.permitido || !userData) {
      console.warn("[/api/auth/me] Acceso bloqueado:", authUser.id, acceso.permitido ? "sin_ficha" : acceso.motivo);
      return NextResponse.json({
        success: false,
        user: null,
        bloqueado: true,
        motivo: acceso.permitido ? "sin_ficha" : acceso.motivo,
        error: MENSAJE_ACCESO_BLOQUEADO,
      }, { status: 403 });
    }

    // Permisos efectivos (rol + ajustes del empleado) para que el navegador muestre u oculte menús y botones.
    // Solo es presentación: la seguridad real la aplican las rutas de la API.
    const ctx = await getAuthContext();
    const permisos = permisosEfectivos(userData.role, ctx.permisosExplicitos);

    return NextResponse.json({
      success: true,
      user: {
        id: userData.id,
        email: userData.email,
        name: userData.name,
        role: userData.role,
        fotoPerfil: userData.foto_perfil,
        activo: userData.activo,
        distribuidorId: userData.distribuidor_id,
        permisos,
      },
    });
  } catch (error) {
    console.error("Error en /api/auth/me:", error);
    return NextResponse.json({ success: false, user: null }, { status: 500 });
  }
}
