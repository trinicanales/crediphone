import { createAdminClient } from "@/lib/supabase/admin";

/** Vigencia del enlace desde su creación: tiempo de reparación + garantía (90 días) con margen. */
export const DIAS_VIGENCIA_ENLACE = 180;

/**
 * Garantiza que la orden tenga un enlace de seguimiento vigente. Si ya existe uno que no ha
 * vencido no hace nada. Nunca lanza error (no debe bloquear la creación de la orden).
 */
export async function asegurarTrackingToken(ordenId: string): Promise<void> {
  try {
    const supabase = createAdminClient();
    const { data: vigente } = await supabase
      .from("tracking_tokens")
      .select("id")
      .eq("orden_id", ordenId)
      .gt("expires_at", new Date().toISOString())
      .limit(1)
      .maybeSingle();
    if (vigente) return;

    const { randomBytes } = await import("crypto");
    const expiresAt = new Date(Date.now() + DIAS_VIGENCIA_ENLACE * 86_400_000);
    await supabase.from("tracking_tokens").insert({
      orden_id: ordenId,
      token: randomBytes(32).toString("hex"),
      expires_at: expiresAt.toISOString(),
      activa: true,
      accesos: 0,
    });
  } catch (e) {
    console.error("[tracking] No se pudo crear el enlace de seguimiento (no bloquea):", e);
  }
}
