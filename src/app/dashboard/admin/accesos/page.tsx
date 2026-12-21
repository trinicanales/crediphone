"use client";

import { useState, useEffect, useCallback } from "react";
import { ShieldOff, RefreshCw, Unlock } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { Modal } from "@/components/ui/Modal";

interface ItemAcceso {
  id: string;
  email: string;
  nombre: string;
  rol: string | null;
  tienda: string | null;
  tiendaActiva: boolean | null;
  motivo: "sin_ficha" | "desactivado" | "sin_tienda" | "tienda_inactiva";
  bloqueoSupabase: boolean;
  tieneFicha: boolean;
  ultimoAcceso: string | null;
}

const MOTIVO_TEXTO: Record<ItemAcceso["motivo"], string> = {
  sin_ficha: "Cuenta sin ficha de empleado",
  desactivado: "Empleado desactivado",
  sin_tienda: "Sin tienda asignada",
  tienda_inactiva: "Su tienda está inactiva",
};

function fechaCorta(iso: string | null) {
  if (!iso) return "nunca";
  return new Date(iso).toLocaleDateString("es-MX", { day: "2-digit", month: "short", year: "numeric" });
}

export default function AccesosBloqueadosPage() {
  const [items, setItems] = useState<ItemAcceso[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState("");
  const [aviso, setAviso] = useState("");
  const [confirmar, setConfirmar] = useState<ItemAcceso | null>(null);
  const [trabajando, setTrabajando] = useState(false);

  const cargar = useCallback(async () => {
    setCargando(true);
    setError("");
    try {
      const res = await fetch("/api/admin/accesos");
      const data = await res.json();
      if (!res.ok || !data.success) {
        setError(data.error || "No se pudo leer la lista");
        setItems([]);
      } else {
        setItems(data.data);
      }
    } catch {
      setError("No se pudo conectar con el servidor");
    } finally {
      setCargando(false);
    }
  }, []);

  useEffect(() => {
    cargar();
  }, [cargar]);

  async function reactivar(item: ItemAcceso) {
    setTrabajando(true);
    setError("");
    setAviso("");
    try {
      const res = await fetch("/api/admin/accesos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: item.id,
          activarTienda: item.motivo === "tienda_inactiva",
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setError(data.error || "No se pudo reactivar");
      } else {
        setAviso(data.message || "Cuenta reactivada.");
        setConfirmar(null);
        await cargar();
      }
    } catch {
      setError("No se pudo conectar con el servidor");
    } finally {
      setTrabajando(false);
    }
  }

  return (
    <div className="p-4 md:p-6 max-w-5xl mx-auto">
      <div className="flex items-center justify-between gap-3 mb-4">
        <div className="flex items-center gap-3">
          <ShieldOff size={22} style={{ color: "var(--color-danger)" }} />
          <div>
            <h1 className="text-xl font-semibold" style={{ color: "var(--color-text-primary)" }}>
              Accesos bloqueados
            </h1>
            <p className="text-sm" style={{ color: "var(--color-text-secondary)" }}>
              Cuentas que no pueden entrar al sistema. Solo tú puedes reactivarlas.
            </p>
          </div>
        </div>
        <Button variant="secondary" size="sm" onClick={cargar} disabled={cargando}>
          <RefreshCw size={14} className="mr-1" />Actualizar
        </Button>
      </div>

      {aviso && (
        <div className="mb-3 px-4 py-3 rounded-lg text-sm" role="status"
          style={{ background: "var(--color-success-bg)", border: "1px solid var(--color-success)", color: "var(--color-success-text)" }}>
          {aviso}
        </div>
      )}
      {error && (
        <div className="mb-3 px-4 py-3 rounded-lg text-sm" role="alert"
          style={{ background: "var(--color-danger-bg)", border: "1px solid var(--color-danger)", color: "var(--color-danger-text)" }}>
          {error}
        </div>
      )}

      {cargando ? (
        <p className="text-sm" style={{ color: "var(--color-text-secondary)" }}>Cargando…</p>
      ) : items.length === 0 ? (
        <Card>
          <p className="p-4 text-sm" style={{ color: "var(--color-text-secondary)" }}>
            No hay cuentas bloqueadas.
          </p>
        </Card>
      ) : (
        <div className="flex flex-col gap-3">
          {items.map((it) => (
            <Card key={it.id}>
              <div className="p-4 flex flex-col md:flex-row md:items-center gap-3 justify-between">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-medium" style={{ color: "var(--color-text-primary)" }}>{it.nombre}</span>
                    {it.rol && <Badge variant="default">{it.rol}</Badge>}
                    <Badge variant="danger">{MOTIVO_TEXTO[it.motivo]}</Badge>
                    {it.bloqueoSupabase && <Badge variant="warning">Bloqueada en Supabase</Badge>}
                  </div>
                  <div className="text-sm font-mono break-all mt-1" style={{ color: "var(--color-text-secondary)" }}>
                    {it.email}
                  </div>
                  <div className="text-xs mt-1" style={{ color: "var(--color-text-muted)" }}>
                    {it.tienda ? `Tienda: ${it.tienda}${it.tiendaActiva === false ? " (inactiva)" : ""} · ` : ""}
                    Último acceso: {fechaCorta(it.ultimoAcceso)}
                  </div>
                </div>
                <Button variant="primary" size="sm" onClick={() => setConfirmar(it)}>
                  <Unlock size={14} className="mr-1" />Reactivar
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal
        isOpen={!!confirmar}
        onClose={() => !trabajando && setConfirmar(null)}
        title="Reactivar acceso"
        size="sm"
      >
        {confirmar && (
          <div className="flex flex-col gap-4">
            <p className="text-sm" style={{ color: "var(--color-text-primary)" }}>
              ¿Reactivar a <strong>{confirmar.nombre}</strong> ({confirmar.email})?
            </p>
            {confirmar.motivo === "tienda_inactiva" && (
              <p className="text-sm" style={{ color: "var(--color-warning-text)" }}>
                Su tienda &ldquo;{confirmar.tienda}&rdquo; está inactiva: también se activará la tienda para que pueda entrar.
              </p>
            )}
            {!confirmar.tieneFicha && (
              <p className="text-sm" style={{ color: "var(--color-warning-text)" }}>
                Esta cuenta no tiene ficha de empleado. Se quita el bloqueo, pero no podrá entrar hasta darla de alta en Empleados.
              </p>
            )}
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setConfirmar(null)} disabled={trabajando}>Cancelar</Button>
              <Button variant="primary" onClick={() => reactivar(confirmar)} disabled={trabajando}>
                {trabajando ? "Reactivando…" : "Sí, reactivar"}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
