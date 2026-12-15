/**
 * PRUEBA de avisos de transferencias BanCoppel (solo pruebas, no se usa en locales).
 *
 * Todo lo de esta prueba vive aparte para poder quitarlo fácil:
 *   - tablas prueba_transferencias y prueba_transferencias_llaves
 *   - src/lib/prueba-transferencias
 *   - src/app/api/prueba-transferencias
 *   - src/app/prueba-transferencias
 *
 * No hay inicio de sesión: el acceso es por llaves largas en el enlace.
 * En la base solo se guarda el hash SHA-256 de cada llave, nunca la llave.
 */
import { createAdminClient } from "@/lib/supabase/admin";

export type TipoLlave = "pagina" | "celular";

const LLAVE_REGEX = /^[A-Za-z0-9_-]{24,128}$/;

export async function sha256Hex(texto: string): Promise<string> {
  const datos = new TextEncoder().encode(texto);
  const hash = await crypto.subtle.digest("SHA-256", datos);
  return Array.from(new Uint8Array(hash))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/** Devuelve true si la llave existe, está activa y es del tipo pedido. */
export async function verificarLlave(llave: string, tipo: TipoLlave): Promise<boolean> {
  if (!llave || !LLAVE_REGEX.test(llave)) return false;
  const hash = await sha256Hex(llave);
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("prueba_transferencias_llaves")
    .select("id")
    .eq("llave_hash", hash)
    .eq("tipo", tipo)
    .eq("activa", true)
    .maybeSingle();
  if (error) return false;
  return !!data;
}

/**
 * Saca el monto de un texto de aviso. Ejemplos que reconoce:
 * "$1,250.00", "$ 350", "MXN 1250.50", "1,250.00 MXN", "por $80.00".
 * Si no encuentra monto devuelve null.
 */
export function extraerMonto(texto: string): number | null {
  if (!texto) return null;
  const patrones = [
    /\$\s?([0-9]{1,3}(?:,[0-9]{3})+(?:\.[0-9]{1,2})?|[0-9]+(?:\.[0-9]{1,2})?)/,
    /MXN\s?([0-9]{1,3}(?:,[0-9]{3})+(?:\.[0-9]{1,2})?|[0-9]+(?:\.[0-9]{1,2})?)/i,
    /([0-9]{1,3}(?:,[0-9]{3})+(?:\.[0-9]{1,2})?|[0-9]+\.[0-9]{2})\s?(?:MXN|pesos)/i,
  ];
  for (const p of patrones) {
    const m = texto.match(p);
    if (m) {
      const n = Number(m[1].replace(/,/g, ""));
      if (Number.isFinite(n) && n > 0) return n;
    }
  }
  return null;
}

export interface PruebaTransferencia {
  id: string;
  recibidoAt: string;
  avisoAt: string | null;
  app: string | null;
  titulo: string | null;
  texto: string | null;
  monto: number | null;
  repeticiones: number;
  confirmado: boolean;
  confirmadoPor: string | null;
  confirmadoAt: string | null;
}

export function mapPruebaTransferencia(row: Record<string, unknown>): PruebaTransferencia {
  return {
    id: row.id as string,
    recibidoAt: row.recibido_at as string,
    avisoAt: (row.aviso_at as string) ?? null,
    app: (row.app as string) ?? null,
    titulo: (row.titulo as string) ?? null,
    texto: (row.texto as string) ?? null,
    monto: row.monto === null || row.monto === undefined ? null : Number(row.monto),
    repeticiones: Number(row.repeticiones ?? 1),
    confirmado: !!row.confirmado,
    confirmadoPor: (row.confirmado_por as string) ?? null,
    confirmadoAt: (row.confirmado_at as string) ?? null,
  };
}
