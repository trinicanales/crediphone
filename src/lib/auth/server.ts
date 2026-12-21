import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { decidirAcceso, leerFilaAcceso } from "@/lib/auth/acceso";

/**
 * Obtiene el distribuidor_id del usuario autenticado actual.
 * Retorna null si no hay usuario o no tiene distribuidor asignado.
 */
export async function getDistribuidorId(): Promise<string | null> {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();

    if (!user) return null;

    // Use admin client to reliably get metadata regardless of RLS
    const adminClient = createAdminClient();
    const { data: userData } = await adminClient
        .from("users")
        .select("distribuidor_id")
        .eq("id", user.id)
        .single();

    return userData?.distribuidor_id || null;
}

/**
 * Obtiene el contexto de autenticación completo: userId, role, distribuidorId
 * y los permisos explícitos del empleado (FASE 56).
 *
 * - super_admin → distribuidorId = null, isSuperAdmin = true (ve todo)
 * - admin/vendedor/etc. → distribuidorId = su tienda, isSuperAdmin = false
 * - no autenticado → userId = null
 *
 * permisosExplicitos: overrides por empleado { [permiso]: activo }
 * La evaluación final se hace con tienePermiso() de @/lib/permisos
 */
export async function getAuthContext(): Promise<{
    userId: string | null;
    role: string | null;
    distribuidorId: string | null;
    isSuperAdmin: boolean;
    permisosExplicitos: Record<string, boolean>;
}> {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();

    if (!user) {
        return { userId: null, role: null, distribuidorId: null, isSuperAdmin: false, permisosExplicitos: {} };
    }

    const adminClient = createAdminClient();

    // Fetch ficha (+ estado de su tienda) en paralelo con los permisos explícitos
    const [{ fila: userData, errorLectura }, { data: permisosRows }] = await Promise.all([
        leerFilaAcceso(adminClient, user.id, "role, distribuidor_id, activo"),
        adminClient
            .from("permisos_empleado")
            .select("permiso, activo")
            .eq("usuario_id", user.id),
    ]);

    const sinSesion = { userId: null, role: null, distribuidorId: null, isSuperAdmin: false, permisosExplicitos: {} };

    // Si la base falla NO se deja pasar a nadie (lado seguro); la sesión no se cierra.
    if (errorLectura) {
        return sinSesion;
    }

    // Se trata como SIN SESIÓN a quien: no tiene ficha en `users`, está desactivado,
    // no tiene tienda (y no es super_admin) o su tienda está inactiva. Ver lib/auth/acceso.ts.
    if (!decidirAcceso(userData).permitido) {
        return sinSesion;
    }

    const role = userData?.role || null;
    const distribuidorId = userData?.distribuidor_id || null;
    const isSuperAdmin = role === "super_admin";

    const permisosExplicitos: Record<string, boolean> = {};
    for (const row of permisosRows ?? []) {
        permisosExplicitos[row.permiso as string] = row.activo as boolean;
    }

    return { userId: user.id, role, distribuidorId, isSuperAdmin, permisosExplicitos };
}
