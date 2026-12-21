/**
 * Regla única de acceso: ¿esta cuenta puede usar el sistema?
 *
 * Se usa en getAuthContext() (todas las API), en /api/auth/me (login y
 * navegador) para que las tres capas decidan EXACTAMENTE igual.
 *
 * Bloquea (se trata como "sin sesión") a quien:
 *  - tiene cuenta de acceso pero NO tiene ficha en la tabla `users`  → sin_ficha
 *  - tiene la ficha desactivada (users.activo = false)                → desactivado
 *  - no es super_admin y no tiene tienda asignada                      → sin_tienda
 *  - pertenece a una tienda inactiva (distribuidores.activo = false)   → tienda_inactiva
 *
 * super_admin (Trini) nunca depende de la tienda.
 * Reactivar: solo desde Administración > Accesos bloqueados (super_admin).
 */
import type { SupabaseClient } from "@supabase/supabase-js";

export type MotivoBloqueo =
  | "sin_ficha"
  | "desactivado"
  | "sin_tienda"
  | "tienda_inactiva";

export const MENSAJE_ACCESO_BLOQUEADO =
  "Tu acceso está deshabilitado. Pide a Trini (administrador general) que lo reactive.";

type TiendaEmbebida = { activo: boolean | null; nombre?: string | null };

export interface FilaAcceso {
  id?: string;
  email?: string | null;
  name?: string | null;
  foto_perfil?: string | null;
  role: string | null;
  distribuidor_id: string | null;
  activo: boolean | null;
  distribuidores?: TiendaEmbebida | TiendaEmbebida[] | null;
}

export type ResultadoAcceso =
  | { permitido: true }
  | { permitido: false; motivo: MotivoBloqueo };

function tiendaDe(fila: FilaAcceso): TiendaEmbebida | null {
  const t = fila.distribuidores;
  if (!t) return null;
  return Array.isArray(t) ? (t[0] ?? null) : t;
}

/** Decisión pura (sin base de datos): fácil de probar. */
export function decidirAcceso(fila: FilaAcceso | null | undefined): ResultadoAcceso {
  if (!fila) return { permitido: false, motivo: "sin_ficha" };
  if (fila.activo === false) return { permitido: false, motivo: "desactivado" };
  if (fila.role === "super_admin") return { permitido: true };
  if (!fila.distribuidor_id) return { permitido: false, motivo: "sin_tienda" };
  const tienda = tiendaDe(fila);
  if (!tienda || tienda.activo !== true) {
    return { permitido: false, motivo: "tienda_inactiva" };
  }
  return { permitido: true };
}

/**
 * Lee la ficha del usuario junto con el estado de su tienda.
 * `errorLectura = true` significa que la base falló (no que la cuenta esté
 * bloqueada): el que llama decide cerrar el paso sin cerrar la sesión.
 */
export async function leerFilaAcceso(
  admin: SupabaseClient,
  userId: string,
  columnas = "id, email, name, role, foto_perfil, activo, distribuidor_id"
): Promise<{ fila: FilaAcceso | null; errorLectura: boolean }> {
  const { data, error } = await admin
    .from("users")
    .select(`${columnas}, distribuidores(activo, nombre)`)
    .eq("id", userId)
    .maybeSingle();

  if (!error) {
    return { fila: (data as unknown as FilaAcceso | null) ?? null, errorLectura: false };
  }

  // Respaldo: dos consultas simples (por si falla la relación embebida).
  console.error("[acceso] consulta con relación falló, uso respaldo:", error.message);
  const { data: u, error: e2 } = await admin
    .from("users")
    .select(columnas)
    .eq("id", userId)
    .maybeSingle();
  if (e2) {
    console.error("[acceso] no se pudo leer la ficha:", e2.message);
    return { fila: null, errorLectura: true };
  }
  if (!u) return { fila: null, errorLectura: false };

  const fila = u as unknown as FilaAcceso;
  if (fila.distribuidor_id) {
    const { data: d, error: e3 } = await admin
      .from("distribuidores")
      .select("activo, nombre")
      .eq("id", fila.distribuidor_id)
      .maybeSingle();
    if (e3) {
      console.error("[acceso] no se pudo leer la tienda:", e3.message);
      return { fila: null, errorLectura: true };
    }
    fila.distribuidores = (d as TiendaEmbebida | null) ?? null;
  }
  return { fila, errorLectura: false };
}
