"use client";

import { useState } from "react";
import { Plus, Trash2, Save, X } from "lucide-react";

export interface ClienteEditable {
  id: string;
  nombre: string;
  apellido: string;
  telefono: string;
  email?: string | null;
  direccion?: string | null;
  telefonos_adicionales?: { telefono: string; etiqueta?: string | null }[];
}

const limpiar = (s: string) => s.replace(/\s+/g, " ").trim();

const campo: React.CSSProperties = {
  width: "100%",
  borderRadius: "0.5rem",
  border: "2px solid var(--color-border)",
  background: "var(--color-bg-sunken)",
  color: "var(--color-text-primary)",
  padding: "0.5rem 0.75rem",
  fontSize: "0.875rem",
};

/**
 * Edita nombre, teléfonos y datos de un cliente YA elegido, sin crear uno nuevo.
 * El teléfono principal es el que usa el sistema para WhatsApp; los demás son números alternos.
 */
export function EditarClienteInline({
  cliente,
  onGuardado,
  onCancelar,
}: {
  cliente: ClienteEditable;
  onGuardado: (actualizado: ClienteEditable) => void;
  onCancelar: () => void;
}) {
  const [nombre, setNombre] = useState(limpiar(cliente.nombre));
  const [apellido, setApellido] = useState(limpiar(cliente.apellido));
  const [telefono, setTelefono] = useState(cliente.telefono ?? "");
  const [email, setEmail] = useState(cliente.email ?? "");
  const [direccion, setDireccion] = useState(cliente.direccion ?? "");
  const [extras, setExtras] = useState<{ telefono: string; etiqueta: string }[]>(
    (cliente.telefonos_adicionales ?? []).map((t) => ({ telefono: t.telefono, etiqueta: t.etiqueta ?? "" }))
  );
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");

  async function guardar() {
    if (!limpiar(nombre) || !limpiar(apellido) || !telefono.trim()) {
      setError("Nombre, apellido y teléfono son obligatorios.");
      return;
    }
    setGuardando(true);
    setError("");
    try {
      const res = await fetch(`/api/clientes/${cliente.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nombre: limpiar(nombre),
          apellido: limpiar(apellido),
          telefono: telefono.trim(),
          email: email.trim() || null,
          direccion: direccion.trim() || cliente.direccion || "Sin dirección",
          telefonosAdicionales: extras
            .map((t) => ({ telefono: t.telefono.trim(), etiqueta: t.etiqueta.trim() || null }))
            .filter((t) => t.telefono),
        }),
      });
      const data = await res.json().catch(() => null);
      if (!data?.success) {
        setError(data?.error || data?.message || "No se pudo guardar el cliente.");
        return;
      }
      onGuardado(data.data as ClienteEditable);
    } catch {
      setError("Error de conexión. Intenta de nuevo.");
    } finally {
      setGuardando(false);
    }
  }

  return (
    <div
      className="space-y-3 rounded-xl p-4"
      style={{ border: "2px solid var(--color-accent)", background: "var(--color-bg-surface)" }}
    >
      <h4 style={{ fontSize: "0.875rem", fontWeight: 700, color: "var(--color-accent)" }}>Editar cliente</h4>
      <div className="grid grid-cols-2 gap-3">
        <input style={campo} value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Nombre *" autoComplete="off" />
        <input style={campo} value={apellido} onChange={(e) => setApellido(e.target.value)} placeholder="Apellido *" autoComplete="off" />
      </div>
      <input
        style={campo}
        type="tel"
        inputMode="tel"
        value={telefono}
        onChange={(e) => setTelefono(e.target.value)}
        placeholder="Teléfono principal *"
      />

      <div className="space-y-2">
        <p style={{ fontSize: "0.75rem", fontWeight: 600, color: "var(--color-text-secondary)" }}>
          Otros teléfonos de este cliente
        </p>
        {extras.map((t, i) => (
          <div key={i} className="flex gap-2">
            <input
              style={campo}
              type="tel"
              inputMode="tel"
              value={t.telefono}
              onChange={(e) => setExtras(extras.map((x, j) => (j === i ? { ...x, telefono: e.target.value } : x)))}
              placeholder="Teléfono"
            />
            <input
              style={{ ...campo, maxWidth: "9rem" }}
              value={t.etiqueta}
              onChange={(e) => setExtras(extras.map((x, j) => (j === i ? { ...x, etiqueta: e.target.value } : x)))}
              placeholder="Casa, trabajo…"
            />
            <button
              type="button"
              onClick={() => setExtras(extras.filter((_, j) => j !== i))}
              title="Quitar teléfono"
              style={{ color: "var(--color-danger)" }}
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        ))}
        <button
          type="button"
          onClick={() => setExtras([...extras, { telefono: "", etiqueta: "" }])}
          className="flex items-center gap-1 text-xs font-semibold"
          style={{ color: "var(--color-accent)" }}
        >
          <Plus className="h-3.5 w-3.5" /> Agregar otro teléfono
        </button>
      </div>

      <input style={campo} type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email (opcional)" />
      <input style={campo} value={direccion} onChange={(e) => setDireccion(e.target.value)} placeholder="Dirección (opcional)" />

      {error && (
        <p className="text-sm rounded-lg px-3 py-2" style={{ background: "var(--color-danger-bg)", color: "var(--color-danger)" }}>
          {error}
        </p>
      )}
      <div className="flex gap-2 justify-end">
        <button
          type="button"
          onClick={onCancelar}
          disabled={guardando}
          className="flex items-center gap-1 rounded-lg px-3 py-2 text-sm font-medium"
          style={{ border: "1px solid var(--color-border)", color: "var(--color-text-secondary)" }}
        >
          <X className="h-4 w-4" /> Cancelar
        </button>
        <button
          type="button"
          onClick={guardar}
          disabled={guardando}
          className="flex items-center gap-1 rounded-lg px-3 py-2 text-sm font-semibold"
          style={{ background: "var(--color-accent)", color: "#fff", opacity: guardando ? 0.6 : 1 }}
        >
          <Save className="h-4 w-4" /> {guardando ? "Guardando…" : "Guardar cambios"}
        </button>
      </div>
    </div>
  );
}
