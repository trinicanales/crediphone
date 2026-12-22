"use client";

import { useState, useEffect, useRef } from "react";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { EnvioPresupuesto } from "./EnvioPresupuesto";
import { ofrecerMensajeEstado } from "@/lib/reparaciones/mensaje-estado";
import { ChecklistAperturaPanel } from "./ChecklistAperturaPanel";
import { Zap, CheckCircle, Plus, Search, Loader2 } from "lucide-react";
import type { ParteReemplazada, OrdenReparacionDetallada, Producto } from "@/types";
import { CondicionEquipoPanel } from "./CondicionEquipoPanel";
import { useAuth } from "@/components/AuthProvider";

interface ModalDiagnosticoProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  ordenId: string;
  ordenFolio: string;
  dispositivo: string;
  orden?: OrdenReparacionDetallada; // Orden completa (opcional, para EnvioPresupuesto)
}

export function ModalDiagnostico({
  isOpen,
  onClose,
  onSuccess,
  ordenId,
  ordenFolio,
  dispositivo,
  orden,
}: ModalDiagnosticoProps) {
  const { user } = useAuth();
  const puedeVerCostosInternos = user?.role !== "cobrador" && !!user;

  const [submitting, setSubmitting] = useState(false);
  const [diagnosticoGuardado, setDiagnosticoGuardado] = useState(false);
  const [ordenActualizada, setOrdenActualizada] = useState<OrdenReparacionDetallada | null>(null);
  const [cotizacionPreCargada, setCotizacionPreCargada] = useState(false);
  const [cotizacionPiezasPreCargadas, setCotizacionPiezasPreCargadas] = useState(false);
  const [mostrarNuevoProblema, setMostrarNuevoProblema] = useState(false);
  const [mostrarFormRefaccion, setMostrarFormRefaccion] = useState(false);
  const [nuevaRefaccionNombre, setNuevaRefaccionNombre] = useState("");
  const [nuevaRefaccionPrecio, setNuevaRefaccionPrecio] = useState("");
  const [creandoRefaccion, setCreandoRefaccion] = useState(false);
  const preloadedRef = useRef(false);
  const piezasPreloadRef = useRef(false);

  // Form state
  const [formData, setFormData] = useState({
    diagnosticoTecnico: "",
    costoReparacion: 0,
    costoPartes: 0,
    fechaEstimadaEntrega: "",
    notasTecnico: "",
    requiereAprobacion: true,
  });

  const [partes, setPartes] = useState<ParteReemplazada[]>([
    { parte: "", costo: 0, cantidad: 1 },
  ]);

  // Checklist de apertura
  const [checklistResumen, setChecklistResumen] = useState("");
  const [checklistTieneAlertas, setChecklistTieneAlertas] = useState(false);

  // Sugerencias de piezas/servicios por marca+modelo
  interface SugerenciaParte {
    id: string;
    nombre: string;
    precio: number;
    productoId?: string;
    stockDisponible?: number;
  }
  const [sugerencias, setSugerencias] = useState<SugerenciaParte[]>([]);
  const [cargandoSugerencias, setCargandoSugerencias] = useState(false);

  // Piezas ya pedidas al proveedor para esta orden (evita duplicar pedidos)
  interface PedidoPiezaExistente {
    id: string;
    nombrePieza: string;
    estado: "pendiente" | "en_camino" | "recibida" | "verificada_ok" | "defectuosa" | "instalada" | "cancelada";
  }
  const [pedidosExistentes, setPedidosExistentes] = useState<PedidoPiezaExistente[]>([]);

  // Búsqueda libre en inventario (P8a — mismo patrón que OrdenDrawer)
  const [busqTexto, setBusqTexto] = useState("");
  const [busqResultados, setBusqResultados] = useState<Array<{ id: string; nombre: string; costo: number; stock: number }>>([]);
  const [busqCargando, setBusqCargando] = useState(false);
  const busqTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // K3a: quien empieza a capturar el diagnóstico queda registrado como el técnico de la orden
  // (técnico, admin o super_admin). Si la tenía otra persona, se reasigna y queda en el historial.
  const asignadoRef = useRef<string | null>(null);
  useEffect(() => {
    if (!isOpen) {
      asignadoRef.current = null;
      return;
    }
    if (!user || !ordenId || asignadoRef.current === ordenId) return;
    if (!["tecnico", "admin", "super_admin"].includes(user.role)) return;
    asignadoRef.current = ordenId;
    if (orden?.tecnicoId === user.id) return;
    fetch(`/api/reparaciones/${ordenId}/tomar`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ motivo: "inicio_diagnostico" }),
    }).catch(() => {
      // no bloquea la captura del diagnóstico
    });
  }, [isOpen, user, ordenId, orden?.tecnicoId]);

  // Pre-cargar datos existentes cuando el modal abre (F1-B: el técnico nunca empieza en blanco)
  useEffect(() => {
    if (!isOpen || preloadedRef.current) return;
    if (!orden) return;
    preloadedRef.current = true;

    const costoExistente = (orden as any)?.costoReparacion
      || (orden as any)?.presupuestoManoDeObra
      || 0;

    const updates: Partial<{
      costoReparacion: number;
      diagnosticoTecnico: string;
      notasTecnico: string;
      fechaEstimadaEntrega: string;
      requiereAprobacion: boolean;
    }> = {};

    if (costoExistente > 0) {
      setCotizacionPreCargada(true);
      updates.costoReparacion = costoExistente;
      updates.requiereAprobacion = false;
    }

    // F1-B: Pre-cargar diagnóstico existente para no empezar de cero en segunda visita
    if (orden.diagnosticoTecnico) {
      updates.diagnosticoTecnico = orden.diagnosticoTecnico;
    }
    if (orden.notasTecnico) {
      updates.notasTecnico = orden.notasTecnico;
    }
    if (orden.fechaEstimadaEntrega) {
      const d = orden.fechaEstimadaEntrega instanceof Date
        ? orden.fechaEstimadaEntrega
        : new Date(orden.fechaEstimadaEntrega as unknown as string);
      updates.fechaEstimadaEntrega = d.toISOString().split("T")[0];
    }
    if (typeof orden.requiereAprobacion === "boolean" && updates.requiereAprobacion === undefined) {
      updates.requiereAprobacion = orden.requiereAprobacion;
    }

    if (Object.keys(updates).length > 0) {
      setFormData((prev) => ({ ...prev, ...updates }));
    }
  }, [isOpen, orden]);

  // Pre-cargar piezas cotizadas como partes editables (si no hay diagnóstico previo)
  useEffect(() => {
    if (!isOpen || piezasPreloadRef.current) return;
    // Si ya hay partes reales guardadas, no sobrescribir
    if (orden?.partesReemplazadas && orden.partesReemplazadas.length > 0) {
      piezasPreloadRef.current = true;
      return;
    }
    const piezasCot = orden?.piezasCotizacion;
    if (piezasCot && piezasCot.length > 0) {
      piezasPreloadRef.current = true;
      setPartes(piezasCot.map((p) => ({
        parte: p.nombre,
        costo: p.precioUnitario,
        cantidad: p.cantidad,
      })));
      setCotizacionPiezasPreCargadas(true);
    }
  }, [isOpen, orden]);

  // Cargar sugerencias de piezas/servicios cuando se abre el modal
  useEffect(() => {
    const marca = orden?.marcaDispositivo;
    if (!isOpen || !marca) {
      setSugerencias([]);
      return;
    }

    const marcaQ = encodeURIComponent(marca);
    const modeloQ = orden?.modeloDispositivo
      ? `&modelo=${encodeURIComponent(orden.modeloDispositivo)}`
      : "";

    setCargandoSugerencias(true);

    // NOTA: los servicios del catálogo (/api/catalogo-servicios) NO se sugieren aquí a propósito.
    // Ese catálogo ya alimenta "Costo de Mano de Obra" (precargado desde presupuestoManoDeObra);
    // sugerirlo también como "pieza/parte" duplicaba el monto si el técnico lo agregaba en ambos lados.
    fetch(`/api/productos?marca=${marcaQ}${modeloQ}&tipo=pieza_reparacion`)
      .then((r) => (r.ok ? r.json() : { success: false }))
      .then((prodData) => {
        const lista: SugerenciaParte[] = [];

        if (prodData.success && Array.isArray(prodData.data)) {
          for (const p of prodData.data as Producto[]) {
            lista.push({
              id: `sug-prod-${p.id}`,
              nombre: [p.nombre, p.marca, p.modelo].filter(Boolean).join(" — "),
              precio: Number(p.precio ?? 0),
              productoId: p.id,
              stockDisponible: Number(p.stock ?? 0),
            });
          }
        }

        setSugerencias(lista);
      })
      .catch(() => setSugerencias([]))
      .finally(() => setCargandoSugerencias(false));
  }, [isOpen, orden?.marcaDispositivo, orden?.modeloDispositivo]);

  // Cargar piezas ya pedidas al proveedor para esta orden (evita duplicar pedidos)
  useEffect(() => {
    if (!isOpen || !ordenId) {
      setPedidosExistentes([]);
      return;
    }
    fetch(`/api/reparaciones/${ordenId}/pedidos-pieza`)
      .then((r) => (r.ok ? r.json() : { success: false }))
      .then((data) => {
        if (data.success && Array.isArray(data.data)) {
          setPedidosExistentes(
            data.data.map((p: any) => ({ id: p.id, nombrePieza: p.nombrePieza, estado: p.estado }))
          );
        }
      })
      .catch(() => setPedidosExistentes([]));
  }, [isOpen, ordenId]);

  const agregarParteDesdeSugerencia = (sug: SugerenciaParte) => {
    const yaExiste = partes.some((p) => p.parte === sug.nombre && p.costo === sug.precio);
    if (yaExiste) return;
    setPartes((prev) => [
      ...prev.filter((p) => p.parte.trim() !== "" || p.costo > 0),
      { parte: sug.nombre, costo: sug.precio, cantidad: 1, productoId: sug.productoId },
    ]);
  };

  function buscarEnInventario(texto: string) {
    setBusqTexto(texto);
    setBusqResultados([]);
    if (busqTimer.current) clearTimeout(busqTimer.current);
    if (texto.trim().length < 2) return;
    busqTimer.current = setTimeout(async () => {
      setBusqCargando(true);
      try {
        const res = await fetch(`/api/productos?q=${encodeURIComponent(texto.trim())}&limit=5`);
        const data = await res.json();
        if (data.success) {
          setBusqResultados(
            (data.data ?? []).map((p: Producto) => ({
              id: p.id,
              nombre: [p.nombre, p.marca, p.modelo].filter(Boolean).join(" — "),
              costo: Number(p.precio ?? 0),
              stock: Number(p.stock ?? 0),
            }))
          );
        }
      } catch { /* silent */ } finally {
        setBusqCargando(false);
      }
    }, 300);
  }

  function agregarDesdeBusqueda(r: { id: string; nombre: string; costo: number; stock: number }) {
    setPartes((prev) => [
      ...prev.filter((p) => p.parte.trim() !== "" || p.costo > 0),
      { parte: r.nombre, costo: r.costo, cantidad: 1, productoId: r.id },
    ]);
    setBusqTexto("");
    setBusqResultados([]);
  }

  // Calcular costo total de partes
  const costoTotalPartes = partes.reduce(
    (sum, parte) => sum + parte.costo * parte.cantidad,
    0
  );

  // Calcular costo total
  const costoTotal = formData.costoReparacion + costoTotalPartes;

  function handleChange(
    e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>
  ) {
    const { name, value, type } = e.target;

    if (type === "checkbox") {
      const checked = (e.target as HTMLInputElement).checked;
      setFormData((prev) => ({ ...prev, [name]: checked }));
    } else if (type === "number") {
      setFormData((prev) => ({ ...prev, [name]: parseFloat(value) || 0 }));
    } else {
      setFormData((prev) => ({ ...prev, [name]: value }));
    }
  }

  function handleParteChange(
    index: number,
    field: keyof ParteReemplazada,
    value: string | number
  ) {
    const newPartes = [...partes];
    if (field === "costo" || field === "cantidad" || field === "costoInterno" || field === "costoEnvio") {
      newPartes[index][field] = parseFloat(value as string) || 0;
    } else {
      newPartes[index][field] = value as string;
    }
    setPartes(newPartes);
  }

  function agregarParte() {
    setPartes([...partes, { parte: "", costo: 0, cantidad: 1 }]);
  }

  function eliminarParte(index: number) {
    if (partes.length > 1) {
      setPartes(partes.filter((_, i) => i !== index));
    }
  }

  async function handleCrearRefaccion() {
    const nombre = nuevaRefaccionNombre.trim();
    const precio = parseFloat(nuevaRefaccionPrecio) || 0;
    if (!nombre) return;
    try {
      setCreandoRefaccion(true);
      const res = await fetch("/api/productos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nombre, precio, tipo: "pieza_reparacion", stock: 0 }),
      });
      const data = await res.json();
      if (data.success) {
        setPartes((prev) => [
          ...prev.filter((p) => p.parte.trim() !== "" || p.costo > 0),
          { parte: nombre, costo: precio, cantidad: 1, productoId: data.data?.id },
        ]);
        setMostrarFormRefaccion(false);
        setNuevaRefaccionNombre("");
        setNuevaRefaccionPrecio("");
      } else {
        alert(`Error al crear refacción: ${data.error || "Desconocido"}`);
      }
    } catch {
      alert("Error de conexión al crear refacción");
    } finally {
      setCreandoRefaccion(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();

    // Validaciones
    if (!formData.diagnosticoTecnico.trim()) {
      alert("Por favor ingresa el diagnóstico técnico");
      return;
    }

    // Validar que las partes tengan datos completos
    const partesValidas = partes.filter(
      (p) => p.parte.trim() !== "" && p.costo > 0
    );

    try {
      setSubmitting(true);

      // Combinar notas técnicas con el resumen del checklist de apertura
      const notasConChecklist = checklistResumen
        ? checklistResumen + (formData.notasTecnico ? "\n\n" + formData.notasTecnico : "")
        : formData.notasTecnico;

      // Actualizar costo de partes automáticamente
      const payload = {
        diagnostico: {
          ...formData,
          notasTecnico: notasConChecklist,
          costoPartes: costoTotalPartes,
          partesReemplazadas: partesValidas,
        },
      };

      const response = await fetch(`/api/reparaciones/${ordenId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = await response.json();

      if (data.success) {
        const nuevoEstado = formData.requiereAprobacion
          ? "presupuesto"
          : "aprobado";

        // Si requiere aprobación, mostrar componente de envío
        if (formData.requiereAprobacion) {
          // Cargar orden actualizada para EnvioPresupuesto
          const ordenResponse = await fetch(`/api/reparaciones/${ordenId}`);
          const ordenData = await ordenResponse.json();

          if (ordenData.success) {
            setOrdenActualizada(ordenData.data);
            setDiagnosticoGuardado(true);
            alert(
              `✓ Diagnóstico actualizado exitosamente!\nEstado: ${nuevoEstado}\nCosto total: $${costoTotal.toFixed(2)}\n\nAhora puedes enviar el presupuesto al cliente por WhatsApp.`
            );
          }
        } else {
          // Si no requiere aprobación, cerrar normalmente
          alert(
            `✓ Diagnóstico actualizado exitosamente!\nEstado: ${nuevoEstado}\nCosto total: ${costoTotal.toFixed(2)}`
          );
          // La orden pasó sola a "aprobado": antes no se avisaba al cliente. Se ofrece el mensaje con la orden fresca.
          void fetch(`/api/reparaciones/${ordenId}`)
            .then((r) => r.json())
            .then((d) => { if (d?.success && d.data) ofrecerMensajeEstado(d.data, "aprobado"); })
            .catch(() => { /* sin mensaje, el diagnóstico ya quedó guardado */ });
          onSuccess();
          onClose();
          resetForm();
        }
      } else {
        alert(`Error: ${data.message || "No se pudo actualizar el diagnóstico"}`);
      }
    } catch (error) {
      console.error("Error al actualizar diagnóstico:", error);
      alert("Error al actualizar el diagnóstico");
    } finally {
      setSubmitting(false);
    }
  }

  function resetForm() {
    preloadedRef.current = false;
    piezasPreloadRef.current = false;
    setCotizacionPreCargada(false);
    setCotizacionPiezasPreCargadas(false);
    setMostrarNuevoProblema(false);
    setMostrarFormRefaccion(false);
    setNuevaRefaccionNombre("");
    setNuevaRefaccionPrecio("");
    setFormData({
      diagnosticoTecnico: "",
      costoReparacion: 0,
      costoPartes: 0,
      fechaEstimadaEntrega: "",
      notasTecnico: "",
      requiereAprobacion: true,
    });
    setPartes([{ parte: "", costo: 0, cantidad: 1 }]);
    setDiagnosticoGuardado(false);
    setOrdenActualizada(null);
    setChecklistResumen("");
    setChecklistTieneAlertas(false);
  }

  function handleCerrarDespuesDeEnvio() {
    onSuccess();
    onClose();
    resetForm();
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={`Diagnóstico - ${ordenFolio}`}
      size="lg"
    >
      <form onSubmit={handleSubmit} className="space-y-6">
        {/* Información de la orden */}
        <div className="rounded-lg p-4" style={{ background: "var(--color-accent-light)", border: "1px solid var(--color-accent)" }}>
          <p className="text-sm" style={{ color: "var(--color-text-primary)" }}>
            <strong>Dispositivo:</strong> {dispositivo}
          </p>
          <p className="text-sm mt-1" style={{ color: "var(--color-text-primary)" }}>
            <strong>Folio:</strong> {ordenFolio}
          </p>
        </div>

        {/* F1-A: Contexto de Recepción — referencia de solo lectura para el técnico */}
        {orden?.problemaReportado && !diagnosticoGuardado && (
          <div className="rounded-lg overflow-hidden" style={{ border: "1px solid var(--color-border)" }}>
            <div className="px-4 py-2 flex items-center gap-2" style={{ background: "var(--color-bg-elevated)" }}>
              <span className="text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--color-text-muted)" }}>
                Contexto de Recepción
              </span>
              <span className="text-xs px-1.5 py-0.5 rounded" style={{ background: "var(--color-bg-surface)", color: "var(--color-text-muted)", border: "1px solid var(--color-border)" }}>
                Solo lectura
              </span>
            </div>
            <div className="px-4 py-3 space-y-2">
              <div>
                <span className="text-xs font-medium block" style={{ color: "var(--color-text-secondary)" }}>
                  Problema reportado por el cliente:
                </span>
                <p className="text-sm mt-0.5" style={{ color: "var(--color-text-primary)" }}>
                  {orden.problemaReportado}
                </p>
              </div>
              {((orden.snapshotCotizacionInicial ?? orden.piezasCotizacion) ?? []).length > 0 && (
                <div>
                  <span className="text-xs font-medium block mb-1" style={{ color: "var(--color-text-secondary)" }}>
                    Cotización entregada al cliente:
                  </span>
                  <div className="space-y-1">
                    {((orden.snapshotCotizacionInicial ?? orden.piezasCotizacion) ?? []).map((p) => (
                      <div key={p.id} className="flex items-center justify-between text-xs rounded px-2 py-1" style={{ background: "var(--color-bg-elevated)" }}>
                        <span style={{ color: "var(--color-text-primary)" }}>{p.nombre} × {p.cantidad}</span>
                        <span className="font-mono font-semibold" style={{ color: "var(--color-accent)", fontFamily: "var(--font-data)" }}>
                          ${p.precioTotal.toLocaleString("es-MX")}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Condición al llegar — referencia visual para el técnico */}
        {!diagnosticoGuardado && (
          <CondicionEquipoPanel
            condiciones={orden?.condicionesFuncionamiento}
            estadoFisico={orden?.estadoFisicoDispositivo}
          />
        )}

        {/* Banner: cotización ya existe desde la recepción */}
        {cotizacionPreCargada && (
          <div className="rounded-lg p-4" style={{ background: "var(--color-success-bg)", border: "1px solid var(--color-success)" }}>
            <div className="flex items-start gap-3">
              <svg className="w-5 h-5 flex-shrink-0 mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" style={{ color: "var(--color-success)" }}>
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold" style={{ color: "var(--color-success-text)" }}>
                  Cotización pre-cargada desde recepción
                </p>
                <p className="text-xs mt-0.5" style={{ color: "var(--color-success)" }}>
                  El costo de mano de obra ya fue registrado al crear la orden. Puedes ajustarlo si cambia algo.
                </p>
                <button
                  type="button"
                  className="mt-2 text-xs font-medium underline"
                  style={{ color: "var(--color-success-text)" }}
                  onClick={() => setMostrarNuevoProblema((v) => !v)}
                >
                  {mostrarNuevoProblema ? "▲ Ocultar" : "▼ Agregar costo por nuevo problema detectado"}
                </button>
              </div>
            </div>
            {/* Input adicional solo si se encontró un nuevo problema */}
            {mostrarNuevoProblema && (
              <div className="mt-3 pt-3" style={{ borderTop: "1px solid var(--color-success)" }}>
                <label className="block text-xs font-medium mb-1" style={{ color: "var(--color-success-text)" }}>
                  Costo adicional por problema nuevo ($)
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder="0.00"
                  className="w-full px-3 py-2 rounded-lg text-sm focus:outline-none"
                  style={{ border: "1px solid var(--color-success)", background: "var(--color-bg-sunken)", color: "var(--color-text-primary)" }}
                  onChange={(e) => {
                    const extra = parseFloat(e.target.value) || 0;
                    const base = (orden as any)?.costoReparacion ?? (orden as any)?.presupuestoManoDeObra ?? 0;
                    setFormData((prev) => ({ ...prev, costoReparacion: base + extra }));
                  }}
                />
                <p className="text-xs mt-1" style={{ color: "var(--color-success)" }}>
                  Se sumará al costo base. Total mano de obra: <strong>${formData.costoReparacion.toFixed(2)}</strong>
                </p>
              </div>
            )}
          </div>
        )}

        {/* Banner: piezas de cotización pre-cargadas */}
        {cotizacionPiezasPreCargadas && !diagnosticoGuardado && (
          <div className="rounded-lg px-4 py-3 flex items-center gap-2" style={{ background: "var(--color-warning-bg, #fffbeb)", border: "1px solid var(--color-warning, #d97706)" }}>
            <span className="text-sm">📋</span>
            <span className="text-sm font-semibold" style={{ color: "var(--color-warning-text, #92400e)" }}>
              Piezas pre-cargadas desde la cotización inicial
            </span>
            <span className="text-xs" style={{ color: "var(--color-warning, #d97706)" }}>
              — edítalas si cambió algo
            </span>
          </div>
        )}

        {/* Checklist de apertura interna */}
        {!diagnosticoGuardado && (
          <ChecklistAperturaPanel
            onChange={(resumen, tieneAlertas) => {
              setChecklistResumen(resumen);
              setChecklistTieneAlertas(tieneAlertas);
            }}
          />
        )}

        {/* Banner de alerta crítica del checklist (visible aunque el panel esté colapsado) */}
        {checklistTieneAlertas && !diagnosticoGuardado && (
          <div
            className="flex items-start gap-2 rounded-lg px-4 py-3 text-xs"
            style={{
              background: "var(--color-danger-bg)",
              border: "1px solid var(--color-danger)",
              color: "var(--color-danger-text)",
            }}
          >
            <span className="flex-shrink-0 font-bold">⚠️</span>
            <span>
              Se registraron condiciones críticas en el checklist de apertura. Quedará en el
              historial de la orden. Considera agregar un deslinde legal adicional si corresponde.
            </span>
          </div>
        )}

        {/* Diagnóstico Técnico */}
        <div>
          <label className="block text-sm font-medium mb-2" style={{ color: "var(--color-text-secondary)" }}>
            Diagnóstico Técnico <span style={{ color: "var(--color-danger)" }}>*</span>
          </label>
          <textarea
            name="diagnosticoTecnico"
            value={formData.diagnosticoTecnico}
            onChange={handleChange}
            required
            rows={4}
            placeholder="Describe detalladamente el problema encontrado y la solución propuesta"
            className="w-full px-4 py-2 rounded-lg focus:outline-none"
            style={{ border: "1px solid var(--color-border)", background: "var(--color-bg-sunken)", color: "var(--color-text-primary)" }}
          />
        </div>

        {/* Costo de Mano de Obra */}
        <div>
          <label className="block text-sm font-medium mb-2" style={{ color: "var(--color-text-secondary)" }}>
            Costo de Mano de Obra
            {cotizacionPreCargada && (
              <span className="ml-2 text-xs font-normal px-1.5 py-0.5 rounded" style={{ background: "var(--color-success-bg)", color: "var(--color-success-text)" }}>
                Pre-cargado
              </span>
            )}
          </label>
          <div className="relative">
            <span className="absolute left-3 top-2" style={{ color: "var(--color-text-muted)" }}>$</span>
            <input
              type="number"
              name="costoReparacion"
              value={formData.costoReparacion}
              onChange={handleChange}
              onFocus={(e) => e.target.select()}
              min="0"
              step="0.01"
              placeholder="0.00"
              className="w-full pl-8 pr-4 py-2 rounded-lg focus:outline-none"
              style={{ border: "1px solid var(--color-border)", background: "var(--color-bg-sunken)", color: "var(--color-text-primary)" }}
            />
          </div>
        </div>

        {/* Sugerencias de piezas/servicios por marca+modelo */}
        {orden?.marcaDispositivo && (sugerencias.length > 0 || cargandoSugerencias) && !diagnosticoGuardado && (
          <div
            className="rounded-lg p-3 space-y-2"
            style={{
              background: "var(--color-bg-elevated)",
              border: "1px solid var(--color-border)",
            }}
          >
            <div className="flex items-center gap-1.5">
              <Zap className="w-3.5 h-3.5" style={{ color: "var(--color-accent)" }} />
              <span className="text-xs font-semibold" style={{ color: "var(--color-text-secondary)" }}>
                Sugeridas para {orden.marcaDispositivo}
                {orden.modeloDispositivo ? ` ${orden.modeloDispositivo}` : ""}
              </span>
              {cargandoSugerencias && (
                <div
                  className="w-3 h-3 rounded-full border-2 border-t-transparent animate-spin ml-1"
                  style={{ borderColor: "var(--color-accent)", borderTopColor: "transparent" }}
                />
              )}
            </div>
            {sugerencias.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {sugerencias.map((sug) => {
                  const yaAgregada = partes.some(
                    (p) => p.parte === sug.nombre && p.costo === sug.precio
                  );
                  return (
                    <button
                      key={sug.id}
                      type="button"
                      onClick={() => agregarParteDesdeSugerencia(sug)}
                      disabled={yaAgregada}
                      className="flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium transition-all"
                      style={{
                        background: yaAgregada
                          ? "var(--color-success-bg)"
                          : (sug.stockDisponible ?? 0) > 0
                          ? "var(--color-info-bg, #e0f2fe)"
                          : "var(--color-bg-surface)",
                        border: `1px solid ${yaAgregada ? "var(--color-success)" : (sug.stockDisponible ?? 0) > 0 ? "var(--color-info, #0ea5e9)" : "var(--color-border-strong)"}`,
                        color: yaAgregada
                          ? "var(--color-success-text)"
                          : "var(--color-text-primary)",
                        cursor: yaAgregada ? "default" : "pointer",
                      }}
                      title={`${sug.nombre} — $${sug.precio.toLocaleString("es-MX")}${(sug.stockDisponible ?? 0) > 0 ? ` · ${sug.stockDisponible} en inventario` : ""}`}
                    >
                      {yaAgregada ? <CheckCircle className="w-3 h-3" /> : <Plus className="w-3 h-3" />}
                      <span className="max-w-[140px] truncate">{sug.nombre}</span>
                      {(sug.stockDisponible ?? 0) > 0 && !yaAgregada && (
                        <span className="font-bold" style={{ color: "var(--color-info, #0369a1)" }}>
                          ✓{sug.stockDisponible}
                        </span>
                      )}
                      <span style={{ color: "var(--color-accent)", fontFamily: "var(--font-data)" }}>
                        ${sug.precio.toLocaleString("es-MX")}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Piezas ya pedidas al proveedor — evita duplicar pedidos */}
        {pedidosExistentes.filter((p) => p.estado !== "cancelada").length > 0 && (
          <div
            className="rounded-lg p-3 space-y-2"
            style={{ background: "var(--color-warning-bg)", border: "1px solid var(--color-warning)" }}
          >
            <span className="text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--color-warning-text)" }}>
              ⚠️ Piezas ya pedidas al proveedor para esta orden
            </span>
            <div className="space-y-1.5">
              {pedidosExistentes.filter((p) => p.estado !== "cancelada").map((p) => {
                const estadoBadge: Record<string, { label: string; color: string; bg: string }> = {
                  pendiente:     { label: "Pendiente",  color: "var(--color-warning-text)", bg: "var(--color-warning-bg)" },
                  en_camino:     { label: "En camino",  color: "var(--color-info)",          bg: "var(--color-info-bg)" },
                  recibida:      { label: "Recibida",   color: "var(--color-success-text)",  bg: "var(--color-success-bg)" },
                  verificada_ok: { label: "Verificada", color: "var(--color-success-text)",  bg: "var(--color-success-bg)" },
                  defectuosa:    { label: "Defectuosa", color: "var(--color-danger)",         bg: "var(--color-danger-bg)" },
                  instalada:     { label: "Instalada",  color: "var(--color-success-text)",  bg: "var(--color-success-bg)" },
                };
                const badge = estadoBadge[p.estado] ?? { label: p.estado, color: "var(--color-text-muted)", bg: "var(--color-bg-elevated)" };
                return (
                  <div key={p.id} className="flex items-center justify-between text-xs">
                    <span style={{ color: "var(--color-text-primary)" }}>{p.nombrePieza}</span>
                    <span className="px-1.5 py-0.5 rounded-full font-medium" style={{ background: badge.bg, color: badge.color }}>
                      {badge.label}
                    </span>
                  </div>
                );
              })}
            </div>
            <p className="text-xs" style={{ color: "var(--color-warning-text)" }}>
              Revisa esta lista antes de agregar una parte nueva para no duplicar el pedido.
            </p>
          </div>
        )}

        {/* Lista de Partes */}
        <div className="pt-4" style={{ borderTop: "1px solid var(--color-border-subtle)" }}>
          <div className="flex justify-between items-center mb-3">
            <h3 className="text-lg font-semibold" style={{ color: "var(--color-text-primary)" }}>
              🔧 Partes a Reemplazar
            </h3>
            <Button
              type="button"
              variant="secondary"
              onClick={agregarParte}
              className="text-sm"
            >
              + Agregar Parte
            </Button>
          </div>

          {/* Búsqueda libre en inventario */}
          {!diagnosticoGuardado && (
            <div className="relative mb-3">
              <div className="flex items-center gap-2 rounded-lg px-3 py-2" style={{ border: "1px solid var(--color-border)", background: "var(--color-bg-sunken)" }}>
                <Search className="w-3.5 h-3.5 flex-shrink-0" style={{ color: "var(--color-text-muted)" }} />
                <input
                  type="text"
                  value={busqTexto}
                  onChange={(e) => buscarEnInventario(e.target.value)}
                  placeholder="Buscar refacción en inventario..."
                  className="flex-1 bg-transparent text-sm outline-none"
                  style={{ color: "var(--color-text-primary)" }}
                />
                {busqCargando && <Loader2 className="w-3.5 h-3.5 animate-spin flex-shrink-0" style={{ color: "var(--color-text-muted)" }} />}
                {busqTexto && !busqCargando && (
                  <button type="button" onClick={() => { setBusqTexto(""); setBusqResultados([]); }} className="text-xs" style={{ color: "var(--color-text-muted)" }}>✕</button>
                )}
              </div>
              {busqResultados.length > 0 && (
                <div className="absolute z-20 w-full mt-1 rounded-lg overflow-hidden" style={{ background: "var(--color-bg-surface)", border: "1px solid var(--color-border)", boxShadow: "0 4px 16px rgba(0,0,0,0.12)" }}>
                  {busqResultados.map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => agregarDesdeBusqueda(r)}
                      className="w-full flex items-center justify-between px-3 py-2 text-left text-sm"
                      style={{ color: "var(--color-text-primary)" }}
                      onMouseEnter={(e) => (e.currentTarget.style.background = "var(--color-bg-elevated)")}
                      onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
                    >
                      <span className="truncate flex-1">{r.nombre}</span>
                      <span className="flex items-center gap-2 ml-3 flex-shrink-0">
                        {r.stock > 0 && (
                          <span className="text-xs px-1.5 py-0.5 rounded font-medium" style={{ background: "var(--color-success-bg)", color: "var(--color-success-text)" }}>
                            Stock: {r.stock}
                          </span>
                        )}
                        <span className="text-xs font-mono font-semibold" style={{ color: "var(--color-accent)" }}>
                          ${r.costo.toLocaleString("es-MX")}
                        </span>
                      </span>
                    </button>
                  ))}
                </div>
              )}
              {busqTexto.length >= 2 && !busqCargando && busqResultados.length === 0 && (
                <p className="mt-1 text-xs" style={{ color: "var(--color-text-muted)" }}>
                  Sin resultados — agrega manualmente o crea nueva refacción al catálogo.
                </p>
              )}
            </div>
          )}

          <div className="space-y-3">
            {partes.map((parte, index) => (
              <div
                key={index}
                className="grid grid-cols-12 gap-2 items-start p-3 rounded-lg"
                style={{ background: "var(--color-bg-elevated)" }}
              >
                {/* Nombre de la parte */}
                <div className="col-span-5">
                  <input
                    type="text"
                    value={parte.parte}
                    onChange={(e) =>
                      handleParteChange(index, "parte", e.target.value)
                    }
                    placeholder="Ej: Pantalla LCD, Batería"
                    className="w-full px-3 py-2 rounded-lg text-sm focus:outline-none"
                    style={{ border: "1px solid var(--color-border)", background: "var(--color-bg-sunken)", color: "var(--color-text-primary)" }}
                  />
                </div>

                {/* Costo unitario */}
                <div className="col-span-3">
                  <div className="relative">
                    <span className="absolute left-2 top-2 text-sm" style={{ color: "var(--color-text-muted)" }}>
                      $
                    </span>
                    <input
                      type="number"
                      value={parte.costo}
                      onChange={(e) =>
                        handleParteChange(index, "costo", e.target.value)
                      }
                      onFocus={(e) => e.target.select()}
                      min="0"
                      step="0.01"
                      placeholder="0.00"
                      className="w-full pl-6 pr-2 py-2 rounded-lg text-sm focus:outline-none"
                      style={{ border: "1px solid var(--color-border)", background: "var(--color-bg-sunken)", color: "var(--color-text-primary)" }}
                    />
                  </div>
                </div>

                {/* Cantidad */}
                <div className="col-span-2">
                  <input
                    type="number"
                    value={parte.cantidad}
                    onChange={(e) =>
                      handleParteChange(index, "cantidad", e.target.value)
                    }
                    onFocus={(e) => e.target.select()}
                    min="1"
                    placeholder="1"
                    className="w-full px-2 py-2 rounded-lg text-sm focus:outline-none"
                    style={{ border: "1px solid var(--color-border)", background: "var(--color-bg-sunken)", color: "var(--color-text-primary)" }}
                  />
                </div>

                {/* Subtotal y botón eliminar */}
                <div className="col-span-2 flex items-center justify-between">
                  <span className="text-sm font-medium" style={{ color: "var(--color-text-primary)" }}>
                    ${(parte.costo * parte.cantidad).toFixed(2)}
                  </span>
                  {partes.length > 1 && (
                    <button
                      type="button"
                      onClick={() => eliminarParte(index)}
                      className="ml-2"
                      style={{ color: "var(--color-danger)" }}
                      onMouseEnter={e => (e.currentTarget.style.opacity = "0.7")}
                      onMouseLeave={e => (e.currentTarget.style.opacity = "1")}
                    >
                      <svg
                        className="w-5 h-5"
                        fill="none"
                        stroke="currentColor"
                        viewBox="0 0 24 24"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth={2}
                          d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
                        />
                      </svg>
                    </button>
                  )}
                </div>

                {/* Costos internos — todos excepto cobrador */}
                {puedeVerCostosInternos && (
                  <div className="col-span-12 flex gap-2 pt-1">
                    <div className="flex-1">
                      <p className="text-xs mb-1" style={{ color: "var(--color-text-muted)" }}>Costo interno</p>
                      <div className="relative">
                        <span className="absolute left-2 top-1.5 text-xs" style={{ color: "var(--color-text-muted)" }}>$</span>
                        <input
                          type="number"
                          value={parte.costoInterno ?? ""}
                          onChange={(e) => handleParteChange(index, "costoInterno", e.target.value)}
                          onFocus={(e) => e.target.select()}
                          min="0"
                          step="0.01"
                          placeholder="0.00"
                          className="w-full pl-5 pr-2 py-1.5 rounded-md text-xs focus:outline-none font-mono"
                          style={{ border: "1px solid var(--color-border-subtle)", background: "var(--color-bg-sunken)", color: "var(--color-text-secondary)" }}
                        />
                      </div>
                    </div>
                    <div className="flex-1">
                      <p className="text-xs mb-1" style={{ color: "var(--color-text-muted)" }}>Costo envío</p>
                      <div className="relative">
                        <span className="absolute left-2 top-1.5 text-xs" style={{ color: "var(--color-text-muted)" }}>$</span>
                        <input
                          type="number"
                          value={parte.costoEnvio ?? ""}
                          onChange={(e) => handleParteChange(index, "costoEnvio", e.target.value)}
                          onFocus={(e) => e.target.select()}
                          min="0"
                          step="0.01"
                          placeholder="0.00"
                          className="w-full pl-5 pr-2 py-1.5 rounded-md text-xs focus:outline-none font-mono"
                          style={{ border: "1px solid var(--color-border-subtle)", background: "var(--color-bg-sunken)", color: "var(--color-text-secondary)" }}
                        />
                      </div>
                    </div>
                    {(parte.costoInterno || parte.costoEnvio) && (
                      <div className="flex-1">
                        <p className="text-xs mb-1" style={{ color: "var(--color-text-muted)" }}>Margen pieza</p>
                        <div className="py-1.5 px-2 rounded-md text-xs font-mono" style={{ background: "var(--color-success-bg)", color: "var(--color-success-text)" }}>
                          ${((parte.costo * parte.cantidad) - ((parte.costoInterno ?? 0) + (parte.costoEnvio ?? 0)) * parte.cantidad).toFixed(2)}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>

          {/* Botón / form inline para crear nueva refacción al catálogo */}
          {!diagnosticoGuardado && (
            <div className="mt-2">
              {!mostrarFormRefaccion ? (
                <button
                  type="button"
                  className="flex items-center gap-1 text-xs font-medium"
                  style={{ color: "var(--color-accent)" }}
                  onClick={() => setMostrarFormRefaccion(true)}
                >
                  <Plus className="w-3 h-3" />
                  Nueva refacción al catálogo
                </button>
              ) : (
                <div className="rounded-lg p-3 space-y-2" style={{ background: "var(--color-bg-elevated)", border: "1px solid var(--color-border)" }}>
                  <p className="text-xs font-semibold" style={{ color: "var(--color-text-secondary)" }}>Crear nueva refacción en catálogo</p>
                  <div className="flex gap-2 flex-wrap">
                    <input
                      type="text"
                      placeholder="Nombre de la pieza"
                      value={nuevaRefaccionNombre}
                      onChange={(e) => setNuevaRefaccionNombre(e.target.value)}
                      className="flex-1 px-2 py-1.5 rounded text-xs focus:outline-none"
                      style={{ border: "1px solid var(--color-border)", background: "var(--color-bg-sunken)", color: "var(--color-text-primary)", minWidth: "140px" }}
                    />
                    <div className="relative">
                      <span className="absolute left-2 top-1.5 text-xs" style={{ color: "var(--color-text-muted)" }}>$</span>
                      <input
                        type="number"
                        placeholder="Precio"
                        value={nuevaRefaccionPrecio}
                        onChange={(e) => setNuevaRefaccionPrecio(e.target.value)}
                        onFocus={(e) => e.target.select()}
                        min="0"
                        step="0.01"
                        className="w-24 pl-5 pr-2 py-1.5 rounded text-xs focus:outline-none"
                        style={{ border: "1px solid var(--color-border)", background: "var(--color-bg-sunken)", color: "var(--color-text-primary)" }}
                      />
                    </div>
                    <button
                      type="button"
                      disabled={creandoRefaccion || !nuevaRefaccionNombre.trim()}
                      onClick={handleCrearRefaccion}
                      className="px-3 py-1.5 rounded text-xs font-medium"
                      style={{ background: "var(--color-accent)", color: "white", opacity: (!nuevaRefaccionNombre.trim() || creandoRefaccion) ? "0.6" : "1" }}
                    >
                      {creandoRefaccion ? "..." : "Guardar"}
                    </button>
                    <button
                      type="button"
                      onClick={() => { setMostrarFormRefaccion(false); setNuevaRefaccionNombre(""); setNuevaRefaccionPrecio(""); }}
                      className="px-2 py-1.5 rounded text-xs"
                      style={{ color: "var(--color-text-muted)" }}
                    >
                      Cancelar
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Total de partes */}
          <div className="mt-3 flex justify-end">
            <div className="px-4 py-2 rounded-lg" style={{ background: "var(--color-accent-light)" }}>
              <span className="text-sm" style={{ color: "var(--color-accent)" }}>Total partes: </span>
              <span className="text-lg font-bold" style={{ color: "var(--color-accent)" }}>
                ${costoTotalPartes.toFixed(2)}
              </span>
            </div>
          </div>
        </div>

        {/* Fecha Estimada */}
        <div>
          <label className="block text-sm font-medium mb-2" style={{ color: "var(--color-text-secondary)" }}>
            Fecha Estimada de Entrega
          </label>
          <input
            type="date"
            name="fechaEstimadaEntrega"
            value={formData.fechaEstimadaEntrega}
            onChange={handleChange}
            min={new Date().toISOString().split("T")[0]}
            className="w-full px-4 py-2 rounded-lg focus:outline-none"
            style={{ border: "1px solid var(--color-border)", background: "var(--color-bg-sunken)", color: "var(--color-text-primary)" }}
          />
        </div>

        {/* Notas del Técnico */}
        <div>
          <label className="block text-sm font-medium mb-2" style={{ color: "var(--color-text-secondary)" }}>
            Notas del Técnico (Internas)
          </label>
          <textarea
            name="notasTecnico"
            value={formData.notasTecnico}
            onChange={handleChange}
            rows={2}
            placeholder="Observaciones adicionales, recomendaciones, etc."
            className="w-full px-4 py-2 rounded-lg focus:outline-none"
            style={{ border: "1px solid var(--color-border)", background: "var(--color-bg-sunken)", color: "var(--color-text-primary)" }}
          />
        </div>

        {/* Requiere Aprobación */}
        <div className="rounded-lg p-4" style={{ background: "var(--color-warning-bg)", border: "1px solid var(--color-warning)" }}>
          <label className="flex items-start cursor-pointer">
            <input
              type="checkbox"
              name="requiereAprobacion"
              checked={formData.requiereAprobacion}
              onChange={handleChange}
              className="mt-1 h-4 w-4 rounded"
            />
            <div className="ml-3">
              <span className="text-sm font-medium" style={{ color: "var(--color-text-primary)" }}>
                Requiere aprobación del cliente
              </span>
              <p className="text-xs mt-1" style={{ color: "var(--color-text-secondary)" }}>
                {formData.requiereAprobacion ? (
                  <>
                    El presupuesto será enviado al cliente para aprobación
                    (estado: <strong>presupuesto</strong>)
                  </>
                ) : (
                  <>
                    La reparación se aprobará automáticamente (estado:{" "}
                    <strong>aprobado</strong>)
                  </>
                )}
              </p>
            </div>
          </label>
        </div>

        {/* Resumen de Costos */}
        <div className="rounded-lg p-4" style={{ background: "var(--color-accent-light)", border: "2px solid var(--color-accent)" }}>
          <h3 className="text-sm font-semibold mb-3" style={{ color: "var(--color-text-primary)" }}>
            💰 Resumen de Costos
          </h3>
          <div className="space-y-2 text-sm">
            <div className="flex justify-between">
              <span style={{ color: "var(--color-text-secondary)" }}>Mano de obra:</span>
              <span className="font-medium" style={{ color: "var(--color-text-primary)" }}>
                ${formData.costoReparacion.toFixed(2)}
              </span>
            </div>
            <div className="flex justify-between">
              <span style={{ color: "var(--color-text-secondary)" }}>Partes:</span>
              <span className="font-medium" style={{ color: "var(--color-text-primary)" }}>${costoTotalPartes.toFixed(2)}</span>
            </div>
            <div className="pt-2 flex justify-between" style={{ borderTop: "2px solid var(--color-accent)" }}>
              <span className="font-bold" style={{ color: "var(--color-text-primary)" }}>TOTAL:</span>
              <span className="font-bold text-2xl" style={{ color: "var(--color-accent)", fontFamily: "var(--font-data)" }}>
                ${costoTotal.toFixed(2)}
              </span>
            </div>
          </div>
        </div>

        {/* Botones */}
        {!diagnosticoGuardado && (
          <div className="flex gap-3 pt-4" style={{ borderTop: "1px solid var(--color-border-subtle)" }}>
            <Button
              type="button"
              variant="secondary"
              onClick={onClose}
              disabled={submitting}
              className="flex-1"
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              variant="primary"
              disabled={submitting}
              className="flex-1"
            >
              {submitting ? "Guardando..." : "Guardar Diagnóstico"}
            </Button>
          </div>
        )}

        {/* Sección de Envío de Presupuesto (solo si requiere aprobación) */}
        {diagnosticoGuardado && ordenActualizada && (
          <div className="pt-6 mt-6" style={{ borderTop: "2px solid var(--color-success)" }}>
            <div className="mb-4">
              <h3 className="text-lg font-bold flex items-center gap-2" style={{ color: "var(--color-text-primary)" }}>
                <span>📱</span>
                <span>Enviar Presupuesto al Cliente</span>
              </h3>
              <p className="text-sm mt-1" style={{ color: "var(--color-text-secondary)" }}>
                El diagnóstico se guardó exitosamente. Ahora puedes enviar el
                presupuesto al cliente por WhatsApp.
              </p>
            </div>

            <EnvioPresupuesto
              orden={ordenActualizada}
              onEnviado={handleCerrarDespuesDeEnvio}
            />

            <div className="mt-4 flex justify-end">
              <Button
                type="button"
                variant="secondary"
                onClick={handleCerrarDespuesDeEnvio}
              >
                Cerrar sin Enviar
              </Button>
            </div>
          </div>
        )}
      </form>
    </Modal>
  );
}

