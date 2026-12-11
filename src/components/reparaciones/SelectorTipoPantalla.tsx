"use client";

import { OPCIONES_PANTALLA, type TipoPantalla } from "@/lib/reparaciones/garantia";

/** Pregunta qué pantalla se instaló antes de entregar: define los días de garantía. */
export function SelectorTipoPantalla({
  valor,
  onChange,
  obligatorio,
}: {
  valor: TipoPantalla | "";
  onChange: (v: TipoPantalla | "") => void;
  obligatorio: boolean;
}) {
  return (
    <div className="space-y-1.5">
      <label className="text-sm font-medium" style={{ color: "var(--color-text-secondary)" }}>
        Pantalla instalada (garantía){obligatorio ? " *" : ""}
      </label>
      <select
        value={valor}
        onChange={(e) => onChange(e.target.value as TipoPantalla | "")}
        className="w-full rounded-xl px-4 py-3 text-sm"
        style={{
          background: "var(--color-bg-sunken)",
          border: `1px solid ${obligatorio && !valor ? "var(--color-warning)" : "var(--color-border)"}`,
          color: "var(--color-text-primary)",
          outline: "none",
        }}
      >
        <option value="">{obligatorio ? "Selecciona…" : "Sin especificar (90 días)"}</option>
        {OPCIONES_PANTALLA.map((o) => (
          <option key={o.valor} value={o.valor}>
            {o.etiqueta} — {o.dias} días
          </option>
        ))}
      </select>
    </div>
  );
}
