import { createAdminClient } from "@/lib/supabase/admin";
import { esTipoPantalla, requiereTipoPantalla, type TipoPantalla } from "./garantia";

/**
 * Antes de entregar (y antes de registrar dinero): decide el tipo de pantalla y lo guarda en la orden.
 * Devuelve `error` si la orden habla de pantalla y nadie indicó qué se instaló.
 */
export async function resolverTipoPantalla(
  ordenId: string,
  elegido: unknown
): Promise<{ tipo: TipoPantalla | null; error?: string }> {
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("ordenes_reparacion")
    .select("problema_reportado, diagnostico_tecnico, piezas_cotizacion, partes_reemplazadas, tipo_pantalla")
    .eq("id", ordenId)
    .single();
  if (error || !data) return { tipo: null, error: "No se pudo leer la orden" };

  const tipo = esTipoPantalla(elegido) ? elegido : (data.tipo_pantalla as TipoPantalla | null);
  if (!tipo) {
    const pideTipo = requiereTipoPantalla({
      problema: data.problema_reportado,
      diagnostico: data.diagnostico_tecnico,
      piezas: data.piezas_cotizacion,
      partes: data.partes_reemplazadas,
    });
    return pideTipo
      ? { tipo: null, error: "Indica qué pantalla se instaló (original/OLED, Incell o ninguna) para la garantía." }
      : { tipo: null };
  }

  const { error: guardarError } = await supabase
    .from("ordenes_reparacion")
    .update({ tipo_pantalla: tipo })
    .eq("id", ordenId);
  if (guardarError) return { tipo: null, error: "No se pudo guardar el tipo de pantalla" };
  return { tipo };
}
