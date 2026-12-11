/**
 * Regla ÚNICA de garantía (decisión de Trini 2026-12-11). Apto para navegador y servidor.
 *   - Pantalla original / OLED: 90 días
 *   - Pantalla Incell: 30 días
 *   - Reparación sin cambio de pantalla: 90 días
 */
export type TipoPantalla = "original_oled" | "incell" | "sin_cambio";

export const OPCIONES_PANTALLA: { valor: TipoPantalla; etiqueta: string; dias: number }[] = [
  { valor: "original_oled", etiqueta: "Pantalla original / OLED", dias: 90 },
  { valor: "incell", etiqueta: "Pantalla Incell", dias: 30 },
  { valor: "sin_cambio", etiqueta: "No se cambió la pantalla", dias: 90 },
];

export function esTipoPantalla(v: unknown): v is TipoPantalla {
  return OPCIONES_PANTALLA.some((o) => o.valor === v);
}

export function diasGarantia(tipo: TipoPantalla | null | undefined): number {
  return OPCIONES_PANTALLA.find((o) => o.valor === tipo)?.dias ?? 90;
}

/** Texto para el ticket, o null si no se cambió pantalla. */
export function etiquetaPantalla(tipo: TipoPantalla | null | undefined): string | null {
  if (tipo === "incell") return "Pantalla Incell";
  if (tipo === "original_oled") return "Pantalla original/OLED";
  return null;
}

/** Campos de la orden (en camelCase o tal como vienen de la base) donde puede aparecer la pantalla. */
export interface TextoOrden {
  problema?: string | null;
  diagnostico?: string | null;
  piezas?: unknown;
  partes?: unknown;
}

const textoDe = (o: TextoOrden) =>
  [o.problema, o.diagnostico, JSON.stringify(o.piezas ?? ""), JSON.stringify(o.partes ?? "")].join(" ");

/** ¿La orden habla de pantalla? Entonces hay que indicar qué se instaló antes de entregar. */
export function requiereTipoPantalla(o: TextoOrden): boolean {
  return /pantalla|display|lcd|t[aá]ctil|touch|incell|oled/i.test(textoDe(o));
}

/** Propuesta inicial cuando el texto ya lo dice. */
export function sugerirTipoPantalla(o: TextoOrden): TipoPantalla | null {
  const t = textoDe(o);
  if (/incell/i.test(t)) return "incell";
  if (/oled|amoled|pantalla original|display original/i.test(t)) return "original_oled";
  return null;
}
