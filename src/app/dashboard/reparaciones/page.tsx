"use client";

import { useEffect, useState, useRef } from "react";
import { Button } from "@/components/ui/Button";
import { ModalOrden } from "@/components/reparaciones/ModalOrden";
import { ModalDiagnostico } from "@/components/reparaciones/ModalDiagnostico";
import { ModalCambiarEstado } from "@/components/reparaciones/ModalCambiarEstado";
import { OrdenCard } from "@/components/reparaciones/cards/OrdenCard";
import { OrdenDrawer } from "@/components/reparaciones/drawer/OrdenDrawer";
import { useAuth } from "@/components/AuthProvider";
import { useDistribuidor } from "@/components/DistribuidorProvider";
import type {
  OrdenReparacionDetallada,
  EstadoOrdenReparacion,
} from "@/types";
import { ExportButton } from "@/components/ui/ExportButton";
import type { ColumnaExport } from "@/hooks/useExportCSV";
import { Wrench, Trash2 } from "lucide-react";
import { PiezasPendientesPanel } from "@/components/reparaciones/PiezasPendientesPanel";
import { OfflineBanner } from "@/components/pos/OfflineBanner";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";
import { createClient } from "@/lib/supabase/client";
import { encolarOperacion } from "@/lib/offline/queue";
import { ofrecerMensajeEstado } from "@/lib/reparaciones/mensaje-estado";

const COLUMNAS_REPARACIONES_CSV: ColumnaExport<OrdenReparacionDetallada>[] = [
  { header: "Folio", accessor: "folio" },
  { header: "Cliente", accessor: (r) => [r.clienteNombre, r.clienteApellido].filter(Boolean).join(" ") },
  { header: "Teléfono", accessor: (r) => r.clienteTelefono ?? "" },
  { header: "Dispositivo", accessor: (r) => `${r.marcaDispositivo} ${r.modeloDispositivo}` },
  { header: "IMEI", accessor: (r) => r.imei ?? "" },
  { header: "Problema", accessor: "problemaReportado" },
  { header: "Estado", accessor: "estado" },
  { header: "Técnico", accessor: "tecnicoNombre" },
  { header: "Costo Reparación ($)", accessor: (r) => Number(r.costoReparacion ?? 0).toFixed(2) },
  { header: "Costo Partes ($)", accessor: (r) => Number(r.costoPartes ?? 0).toFixed(2) },
  { header: "Costo Total ($)", accessor: (r) => Number(r.costoTotal ?? 0).toFixed(2) },
  { header: "Prioridad", accessor: "prioridad" },
  { header: "Garantía", accessor: (r) => r.esGarantia ? "Sí" : "No" },
  { header: "Aprobado Cliente", accessor: (r) => r.aprobadoPorCliente ? "Sí" : "No" },
  { header: "Fecha Recepción", accessor: (r) => r.fechaRecepcion ? new Date(r.fechaRecepcion).toLocaleDateString("es-MX") : "" },
  { header: "Fecha Est. Entrega", accessor: (r) => r.fechaEstimadaEntrega ? new Date(r.fechaEstimadaEntrega).toLocaleDateString("es-MX") : "" },
  { header: "Fecha Completado", accessor: (r) => r.fechaCompletado ? new Date(r.fechaCompletado).toLocaleDateString("es-MX") : "" },
];

// Estados que requieren confirmación (abren ModalCambiarEstado)
const ESTADOS_CRITICOS: EstadoOrdenReparacion[] = ["cancelado", "no_reparable"];

function StatPill({
  label, value, bg, color, onClick, active,
}: {
  label: string; value: number; bg: string; color: string;
  onClick?: () => void; active?: boolean;
}) {
  const [hovered, setHovered] = useState(false);
  return (
    <div
      className="p-4 rounded-xl"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onClick={onClick}
      style={{
        background: bg,
        boxShadow: active ? "var(--shadow-lg)" : hovered ? "var(--shadow-md)" : "var(--shadow-sm)",
        transform: hovered || active ? "translateY(-1px)" : "none",
        transition: "box-shadow 150ms, transform 150ms",
        cursor: onClick ? "pointer" : "default",
        outline: active ? `2px solid ${color}` : "none",
        outlineOffset: "2px",
      }}
    >
      <p className="text-xs font-medium" style={{ color }}>{label}</p>
      <p className="text-2xl font-bold mt-0.5" style={{ color, fontFamily: "var(--font-data)" }}>{value}</p>
    </div>
  );
}

export default function ReparacionesPage() {
  const { user, loading: authLoading } = useAuth();
  const { distribuidorActivo } = useDistribuidor();
  const isOnline = useOnlineStatus();
  const [ordenes, setOrdenes] = useState<OrdenReparacionDetallada[]>([]);
  const [filteredOrdenes, setFilteredOrdenes] = useState<OrdenReparacionDetallada[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  // Global IMEI/folio search against BD (includes archived orders)
  const [globalResults, setGlobalResults] = useState<OrdenReparacionDetallada[] | null>(null);
  const [globalSearching, setGlobalSearching] = useState(false);
  const [filterEstado, setFilterEstado] = useState<EstadoOrdenReparacion | "todas" | "activas" | "garantias" | "vencidas" | "mis_ordenes">("todas");
  const [verArchivadas, setVerArchivadas] = useState(false);
  const [diasListoEntregaMaximo, setDiasListoEntregaMaximo] = useState(30);
  const [stats, setStats] = useState({
    total: 0,
    activas: 0,
    diagnostico: 0,
    esperandoPiezas: 0,
    enReparacion: 0,
    listasEntrega: 0,
    garantiasActivas: 0,
    vencidas: 0,
    misOrdenes: 0,
    entregados: 0,
  });

  // Modal states
  const [modalOrdenOpen, setModalOrdenOpen] = useState(false);
  const [modalDiagnosticoOpen, setModalDiagnosticoOpen] = useState(false);
  const [modalCambiarEstadoOpen, setModalCambiarEstadoOpen] = useState(false);
  const [selectedOrdenForEstado, setSelectedOrdenForEstado] = useState<OrdenReparacionDetallada | null>(null);
  const [selectedOrden, setSelectedOrden] = useState<OrdenReparacionDetallada | null>(null);

  // Delete confirmation
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [deleteConfirmFolio, setDeleteConfirmFolio] = useState<string>("");
  const [deleting, setDeleting] = useState(false);

  // Drawer lateral
  const [drawerOrdenId, setDrawerOrdenId] = useState<string | null>(null);
  const [drawerDefaultTab, setDrawerDefaultTab] = useState("resumen");

  const handledUrlRef = useRef(false);

  // B3: Abrir drawer desde URL ?orden= (link desde panel técnico)
  useEffect(() => {
    if (handledUrlRef.current) return;
    const params = new URLSearchParams(window.location.search);
    const urlOrdenId = params.get("orden");
    const urlBuscar = params.get("buscar");
    if (urlOrdenId) {
      handledUrlRef.current = true;
      setDrawerOrdenId(urlOrdenId);
    } else if (urlBuscar) {
      handledUrlRef.current = true;
      setSearchQuery(urlBuscar);
    }
  }, []);

  // Todos los roles autenticados pueden ver reparaciones
  useEffect(() => {
    if (!authLoading && user) {
      fetchOrdenes();
      fetch("/api/configuracion")
        .then((r) => r.json())
        .then((d) => {
          if (d.success && d.data?.diasListoEntregaMaximo) {
            setDiasListoEntregaMaximo(d.data.diasListoEntregaMaximo);
          }
        })
        .catch(() => {});
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authLoading, user, distribuidorActivo]);

  // Realtime: la lista se refresca sola cuando otro usuario crea o cambia una orden
  // (debounce para agrupar ráfagas de cambios; refresh silencioso, sin spinner)
  const refreshRef = useRef<() => void>(() => {});
  useEffect(() => {
    refreshRef.current = () => { void refreshSilencioso(); };
  });
  useEffect(() => {
    if (authLoading || !user) return;
    const supabase = createClient();
    let timer: ReturnType<typeof setTimeout> | null = null;
    const canal = supabase
      .channel("lista-ordenes-reparacion")
      .on("postgres_changes", { event: "*", schema: "public", table: "ordenes_reparacion" }, () => {
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => refreshRef.current(), 1500);
      })
      .subscribe();
    return () => {
      if (timer) clearTimeout(timer);
      supabase.removeChannel(canal);
    };
  }, [authLoading, user]);

  // Filtrar órdenes cuando cambian filtros o búsqueda
  useEffect(() => {
    filterOrdenes();
  }, [ordenes, searchQuery, filterEstado, verArchivadas]);

  // Calcular stats cuando cambian las órdenes, el límite de días o el usuario
  useEffect(() => {
    calculateStats();
  }, [ordenes, diasListoEntregaMaximo, user]);

  // Búsqueda global contra BD (incluye archivadas) con debounce de 400ms
  useEffect(() => {
    if (searchQuery.length < 3) {
      setGlobalResults(null);
      return;
    }
    setGlobalSearching(true);
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/reparaciones/buscar?q=${encodeURIComponent(searchQuery)}`);
        const data = await res.json();
        if (data.success) setGlobalResults(data.data as OrdenReparacionDetallada[]);
      } catch {
        // silencioso
      } finally {
        setGlobalSearching(false);
      }
    }, 400);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  async function fetchOrdenes() {
    try {
      setLoading(true);
      const headers: Record<string, string> = {};
      if (distribuidorActivo?.id) headers["X-Distribuidor-Id"] = distribuidorActivo.id;
      const response = await fetch("/api/reparaciones?detalladas=true", { headers });
      const data = await response.json();

      if (data.success) {
        setOrdenes(data.data);
      } else {
        console.error("Error al obtener órdenes:", data.error);
      }
    } catch (error) {
      console.error("Error al cargar órdenes:", error);
    } finally {
      setLoading(false);
    }
  }

  async function refreshSilencioso() {
    try {
      const headers: Record<string, string> = {};
      if (distribuidorActivo?.id) headers["X-Distribuidor-Id"] = distribuidorActivo.id;
      const response = await fetch("/api/reparaciones?detalladas=true", { headers });
      const data = await response.json();
      if (data.success) {
        setOrdenes(data.data);
      }
    } catch (error) {
      console.error("Error al refrescar órdenes:", error);
    }
  }

  function calculateStats() {
    const now = Date.now();
    const msPerDay = 86_400_000;
    const total = ordenes.length;
    const activas = ordenes.filter(
      (o) => !["entregado", "cancelado", "no_reparable"].includes(o.estado)
    ).length;
    const diagnostico = ordenes.filter((o) => o.estado === "diagnostico").length;
    const esperandoPiezas = ordenes.filter((o) => o.estado === "esperando_piezas").length;
    const enReparacion = ordenes.filter((o) => o.estado === "en_reparacion").length;
    const listasEntrega = ordenes.filter((o) => o.estado === "listo_entrega").length;
    const garantiasActivas = ordenes.filter(
      (o) => o.esGarantia && !["entregado", "cancelado"].includes(o.estado)
    ).length;
    const misOrdenes = user?.id
      ? ordenes.filter(
          (o) => o.tecnicoId === user.id && !["entregado", "cancelado", "no_reparable"].includes(o.estado)
        ).length
      : 0;
    const vencidas = ordenes.filter((o) => {
      if (o.estado !== "listo_entrega" || !o.fechaCompletado) return false;
      const dias = (now - new Date(o.fechaCompletado).getTime()) / msPerDay;
      return dias > diasListoEntregaMaximo;
    }).length;

    const entregados = ordenes.filter((o) => o.estado === "entregado").length;

    setStats({
      total,
      activas,
      diagnostico,
      esperandoPiezas,
      enReparacion,
      listasEntrega,
      garantiasActivas,
      vencidas,
      misOrdenes,
      entregados,
    });
  }

  function filterOrdenes() {
    let filtered = ordenes;

    // Filtro por búsqueda
    if (searchQuery) {
      const query = searchQuery.toLowerCase();
      filtered = filtered.filter(
        (orden) =>
          orden.folio.toLowerCase().includes(query) ||
          orden.clienteNombre.toLowerCase().includes(query) ||
          (orden.clienteApellido && orden.clienteApellido.toLowerCase().includes(query)) ||
          orden.marcaDispositivo.toLowerCase().includes(query) ||
          orden.modeloDispositivo.toLowerCase().includes(query) ||
          (orden.imei && orden.imei.toLowerCase().includes(query))
      );
    }

    // Filtro por estado
    if (filterEstado === "activas") {
      filtered = filtered.filter(
        (o) => !["entregado", "cancelado", "no_reparable"].includes(o.estado)
      );
    } else if (filterEstado === "mis_ordenes") {
      filtered = filtered.filter(
        (o) => o.tecnicoId === user?.id && !["entregado", "cancelado", "no_reparable"].includes(o.estado)
      );
    } else if (filterEstado === "garantias") {
      filtered = filtered.filter(
        (o) => o.esGarantia && !["entregado", "cancelado"].includes(o.estado)
      );
    } else if (filterEstado === "vencidas") {
      const now = Date.now();
      const msPerDay = 86_400_000;
      filtered = filtered.filter((o) => {
        if (o.estado !== "listo_entrega" || !o.fechaCompletado) return false;
        return (now - new Date(o.fechaCompletado).getTime()) / msPerDay > diasListoEntregaMaximo;
      });
    } else if (filterEstado !== "todas") {
      filtered = filtered.filter((o) => o.estado === filterEstado);
    }

    // M7: Archivar entregados/cancelados/no_reparable por defecto
    // Solo aplica cuando no hay filtro explícito de estado terminal
    const estadosArchivados = ["entregado", "cancelado", "no_reparable"];
    const filtrandoTerminal = estadosArchivados.includes(filterEstado as string);
    if (!verArchivadas && !filtrandoTerminal && filterEstado === "todas") {
      filtered = filtered.filter((o) => !estadosArchivados.includes(o.estado));
    }

    setFilteredOrdenes(filtered);
  }

  function formatFecha(fecha: Date | undefined): string {
    if (!fecha) return "-";
    return new Date(fecha).toLocaleDateString("es-MX", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    });
  }

  function formatCurrency(amount: number): string {
    return new Intl.NumberFormat("es-MX", {
      style: "currency",
      currency: "MXN",
    }).format(amount);
  }

  function handleCambiarEstado(orden: OrdenReparacionDetallada) {
    setSelectedOrdenForEstado(orden);
    setModalCambiarEstadoOpen(true);
  }

  // Desde la tarjeta: cambio inline de estado
  async function handleCambiarEstadoInline(
    orden: OrdenReparacionDetallada,
    nuevoEstado: EstadoOrdenReparacion,
    extra?: { aprobacionPresencial?: boolean }
  ) {
    // Estados críticos → abrir modal con confirmación
    if (ESTADOS_CRITICOS.includes(nuevoEstado)) {
      setSelectedOrdenForEstado(orden);
      setModalCambiarEstadoOpen(true);
      return;
    }
    // Transición directa via API (o cola offline)
    if (!isOnline) {
      await encolarOperacion({
        tipo: "reparacion_estado",
        payload: { id: orden.id, estado: nuevoEstado },
      });
      // Sin internet el cambio solo quedó en cola: no se ofrece el mensaje al cliente todavía
      return undefined;
    }
    try {
      const res = await fetch(`/api/reparaciones/${orden.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ estado: nuevoEstado, ...extra }),
      });
      const data = await res.json();
      if (data.success) {
        await refreshSilencioso();
        return true;
      } else {
        alert(data.error || "Error al cambiar estado");
        return false;
      }
    } catch {
      alert("Error al cambiar estado");
      return false;
    }
  }

  function handleOpenDrawer(orden: OrdenReparacionDetallada, tab = "resumen") {
    setDrawerOrdenId(orden.id);
    setDrawerDefaultTab(tab);
  }

  async function handleEliminarOrden() {
    if (!deleteConfirmId) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/reparaciones/${deleteConfirmId}`, { method: "DELETE" });
      const data = await res.json();
      if (data.success) {
        setDeleteConfirmId(null);
        await refreshSilencioso();
      } else {
        alert(data.error || "Error al eliminar");
      }
    } catch {
      alert("Error al eliminar la orden");
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="p-6">
      <OfflineBanner onSyncComplete={() => void fetchOrdenes()} />
      {/* Header */}
      <div className="mb-6 flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight" style={{ color: "var(--color-text-primary)" }}>
            Gestión de Reparaciones
          </h1>
          <p className="mt-1" style={{ color: "var(--color-text-secondary)" }}>
            Sistema de órdenes de servicio
          </p>
        </div>
        <div className="flex items-center gap-2">
          <ExportButton<OrdenReparacionDetallada>
            datos={filteredOrdenes}
            columnas={COLUMNAS_REPARACIONES_CSV}
            nombreArchivo="reparaciones"
            label="Exportar CSV"
          />
          {user && (
            <Button variant="primary" onClick={() => setModalOrdenOpen(true)}>
              + Nueva Orden
            </Button>
          )}
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-9 gap-3 mb-6">
        <StatPill
          label="Total"
          value={stats.total}
          bg="var(--color-bg-surface)"
          color="var(--color-text-primary)"
          active={filterEstado === "todas" && !verArchivadas}
          onClick={() => { setFilterEstado("todas"); setVerArchivadas(false); }}
        />
        <StatPill
          label="Activas"
          value={stats.activas}
          bg="var(--color-info-bg)"
          color="var(--color-info-text)"
          active={filterEstado === "activas"}
          onClick={() => setFilterEstado("activas")}
        />
        <StatPill
          label="Diagnóstico"
          value={stats.diagnostico}
          bg="var(--color-warning-bg)"
          color="var(--color-warning-text)"
          active={filterEstado === "diagnostico"}
          onClick={() => setFilterEstado("diagnostico")}
        />
        <StatPill
          label="Esp. Piezas"
          value={stats.esperandoPiezas}
          bg="var(--color-warning-bg)"
          color="var(--color-warning-text)"
          active={filterEstado === "esperando_piezas"}
          onClick={() => setFilterEstado("esperando_piezas")}
        />
        <StatPill
          label="En Reparación"
          value={stats.enReparacion}
          bg="var(--color-accent-light)"
          color="var(--color-accent)"
          active={filterEstado === "en_reparacion"}
          onClick={() => setFilterEstado("en_reparacion")}
        />
        <StatPill
          label="Listas Entrega"
          value={stats.listasEntrega}
          bg="var(--color-success-bg)"
          color="var(--color-success-text)"
          active={filterEstado === "listo_entrega"}
          onClick={() => setFilterEstado("listo_entrega")}
        />
        <StatPill
          label="Garantías"
          value={stats.garantiasActivas}
          bg="var(--color-warning-bg)"
          color="var(--color-warning-text)"
          active={filterEstado === "garantias"}
          onClick={() => setFilterEstado("garantias")}
        />
        <StatPill
          label="Entregadas"
          value={stats.entregados}
          bg="var(--color-bg-elevated)"
          color="var(--color-text-secondary)"
          active={filterEstado === "entregado"}
          onClick={() => setFilterEstado("entregado" as typeof filterEstado)}
        />
        {stats.vencidas > 0 && (
          <StatPill
            label={`Vencidas (+${diasListoEntregaMaximo}d)`}
            value={stats.vencidas}
            bg="var(--color-danger-bg)"
            color="var(--color-danger-text)"
            active={filterEstado === "vencidas"}
            onClick={() => setFilterEstado("vencidas")}
          />
        )}
        {user?.role === "tecnico" && (
          <StatPill
            label="Mis Órdenes"
            value={stats.misOrdenes}
            bg={filterEstado === "mis_ordenes" ? "var(--color-accent)" : "var(--color-accent-light)"}
            color={filterEstado === "mis_ordenes" ? "#fff" : "var(--color-accent)"}
            active={filterEstado === "mis_ordenes"}
            onClick={() => setFilterEstado("mis_ordenes")}
          />
        )}
      </div>

      {/* Panel piezas pendientes — visible para todos los roles */}
      <div className="mb-6">
        <PiezasPendientesPanel onAbrirOrden={setDrawerOrdenId} />
      </div>

      {/* Toolbar */}
      <div className="flex flex-col md:flex-row gap-3 mb-6">
        <input
          type="text"
          placeholder="Buscar por folio, cliente, dispositivo, IMEI..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className="flex-1 px-4 py-2 rounded-xl text-sm"
          style={{
            background: "var(--color-bg-surface)",
            border: "1px solid var(--color-border)",
            color: "var(--color-text-primary)",
            boxShadow: "var(--shadow-sm)",
          }}
        />
        <select
          value={filterEstado}
          onChange={(e) => setFilterEstado(e.target.value as EstadoOrdenReparacion | "todas" | "garantias" | "vencidas" | "mis_ordenes")}
          className="w-full md:w-52 px-4 py-2 rounded-xl text-sm"
          style={{
            background: "var(--color-bg-surface)",
            border: "1px solid var(--color-border)",
            color: "var(--color-text-primary)",
            boxShadow: "var(--shadow-sm)",
          }}
        >
          <option value="todas">Todas las órdenes</option>
          <option value="mis_ordenes">Mis órdenes</option>
          <option value="garantias">Solo Garantías</option>
          <option value="vencidas">Sin Recoger (vencidas)</option>
          <option value="recibido">Recibido</option>
          <option value="diagnostico">En Diagnóstico</option>
          <option value="presupuesto">Presupuesto Pendiente</option>
          <option value="aprobado">Aprobado</option>
          <option value="esperando_piezas">Esperando Piezas</option>
          <option value="en_reparacion">En Reparación</option>
          <option value="completado">Completado</option>
          <option value="listo_entrega">Listo para Entrega</option>
          <option value="entregado">Entregado</option>
          <option value="no_reparable">No Reparable</option>
          <option value="cancelado">Cancelado</option>
        </select>
      </div>

      {/* Resultados de búsqueda global (BD completa, incluye archivadas) */}
      {searchQuery.length >= 3 && (
        <div className="mb-6">
          <div className="flex items-center gap-2 mb-3">
            <span className="text-sm font-semibold" style={{ color: "var(--color-text-secondary)" }}>
              Búsqueda global en BD
            </span>
            {globalSearching && (
              <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>buscando...</span>
            )}
            {!globalSearching && globalResults !== null && (
              <span className="text-xs px-2 py-0.5 rounded-full" style={{ background: "var(--color-bg-elevated)", color: "var(--color-text-muted)" }}>
                {globalResults.length} resultado{globalResults.length !== 1 ? "s" : ""}
              </span>
            )}
          </div>
          {!globalSearching && globalResults !== null && globalResults.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
              {globalResults.map((orden) => (
                <div key={orden.id} className="relative">
                  {["entregado", "cancelado", "no_reparable"].includes(orden.estado) && (
                    <span
                      className="absolute top-2 right-2 z-10 text-[10px] font-bold px-1.5 py-0.5 rounded"
                      style={{ background: "var(--color-bg-elevated)", color: "var(--color-text-muted)", border: "1px solid var(--color-border)" }}
                    >
                      Archivada
                    </span>
                  )}
                  <OrdenCard
                    orden={orden}
                    userRole={user?.role || ""}
                    onOpenDrawer={(o) => handleOpenDrawer(o)}
                    onDiagnostico={(o) => {
                      setSelectedOrden(o);
                      setModalDiagnosticoOpen(true);
                    }}
                    onCambiarEstado={handleCambiarEstadoInline}
                    onEliminar={(o) => {
                      setDeleteConfirmId(o.id);
                      setDeleteConfirmFolio(o.folio);
                    }}
                    onRefresh={fetchOrdenes}
                  />
                </div>
              ))}
            </div>
          )}
          {!globalSearching && globalResults !== null && globalResults.length === 0 && (
            <p className="text-sm py-4" style={{ color: "var(--color-text-muted)" }}>
              No se encontraron órdenes para &quot;{searchQuery}&quot; en toda la base de datos
            </p>
          )}
          <div style={{ borderBottom: "1px solid var(--color-border-subtle)", marginTop: "1rem", marginBottom: "1rem" }} />
        </div>
      )}

      {/* Grid de Tarjetas */}
      {loading ? (
        <div className="text-center py-16" style={{ color: "var(--color-text-muted)" }}>
          Cargando órdenes de reparación...
        </div>
      ) : filteredOrdenes.length === 0 ? (
        <div className="text-center py-16">
          <Wrench size={40} className="mx-auto mb-3" style={{ color: "var(--color-border-strong)" }} />
          <p className="text-base font-medium" style={{ color: "var(--color-text-primary)" }}>
            {searchQuery || filterEstado !== "todas" ? "Sin resultados para este filtro" : "No hay órdenes de reparación"}
          </p>
          <p className="text-sm mt-1" style={{ color: "var(--color-text-muted)" }}>
            {!searchQuery && filterEstado === "todas" && "Crea la primera orden con el botón + Nueva Orden"}
            {filterEstado === "mis_ordenes" && "No tienes órdenes activas asignadas"}
          </p>
        </div>
      ) : (
        <>
          {/* Sección con agrupación: listos-para-entregar al FONDO (para todas, activas, mis_ordenes, listo_entrega) */}
          {(filterEstado === "todas" || filterEstado === "listo_entrega" || filterEstado === "activas" || filterEstado === "mis_ordenes") && (() => {
            const listasEntrega = filteredOrdenes.filter((o) => o.estado === "listo_entrega");
            const restantes = filteredOrdenes.filter((o) => o.estado !== "listo_entrega");
            const mostrarEncabezados = listasEntrega.length > 0 && restantes.length > 0;
            return (
              <>
                {restantes.length > 0 && (
                  <div className="mb-6">
                    {mostrarEncabezados && (
                      <h3 className="text-sm font-semibold mb-3" style={{ color: "var(--color-text-muted)" }}>
                        En proceso ({restantes.length})
                      </h3>
                    )}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                      {restantes.map((orden) => (
                        <OrdenCard
                          key={orden.id}
                          orden={orden}
                          userRole={user?.role || ""}
                          onOpenDrawer={(o) => handleOpenDrawer(o)}
                          onDiagnostico={(o) => { setSelectedOrden(o); setModalDiagnosticoOpen(true); }}
                          onCambiarEstado={handleCambiarEstadoInline}
                          onEliminar={(o) => { setDeleteConfirmId(o.id); setDeleteConfirmFolio(o.folio); }}
                          onRefresh={fetchOrdenes}
                        />
                      ))}
                    </div>
                  </div>
                )}
                {listasEntrega.length > 0 && (
                  <div className="mb-6">
                    <div className="flex items-center gap-2 mb-3">
                      <div className="w-2 h-2 rounded-full animate-pulse" style={{ background: "var(--color-success)" }} />
                      <h3 className="text-sm font-bold" style={{ color: "var(--color-success-text)" }}>
                        Listos para Entregar ({listasEntrega.length})
                      </h3>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                      {listasEntrega.map((orden) => (
                        <OrdenCard
                          key={orden.id}
                          orden={orden}
                          userRole={user?.role || ""}
                          onOpenDrawer={(o) => handleOpenDrawer(o)}
                          onDiagnostico={(o) => { setSelectedOrden(o); setModalDiagnosticoOpen(true); }}
                          onCambiarEstado={handleCambiarEstadoInline}
                          onEliminar={(o) => { setDeleteConfirmId(o.id); setDeleteConfirmFolio(o.folio); }}
                          onRefresh={fetchOrdenes}
                        />
                      ))}
                    </div>
                  </div>
                )}
              </>
            );
          })()}
          {/* Grid plano para filtros específicos de estado — con encabezado dinámico */}
          {filterEstado !== "todas" && filterEstado !== "listo_entrega" && filterEstado !== "activas" && filterEstado !== "mis_ordenes" && (() => {
            const etiquetaFiltro: Record<string, string> = {
              garantias: "Garantías activas",
              vencidas: "Sin recoger (vencidas)",
              recibido: "Recibido",
              diagnostico: "En Diagnóstico",
              presupuesto: "Presupuesto pendiente",
              aprobado: "Aprobado",
              esperando_piezas: "Esperando Piezas",
              en_reparacion: "En Reparación",
              completado: "Completado",
              entregado: "Entregado",
              no_reparable: "No Reparable",
              cancelado: "Cancelado",
            };
            const etiqueta = etiquetaFiltro[filterEstado] ?? filterEstado;
            return (
              <>
                <div className="mb-3 flex items-center gap-3">
                  <h3 className="text-sm font-semibold" style={{ color: "var(--color-text-muted)" }}>
                    {etiqueta} ({filteredOrdenes.length})
                  </h3>
                  <button
                    type="button"
                    onClick={() => setFilterEstado("todas")}
                    className="text-xs px-2 py-0.5 rounded-full"
                    style={{ color: "var(--color-text-muted)", border: "1px solid var(--color-border)", background: "none", cursor: "pointer" }}
                  >
                    × limpiar
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                  {filteredOrdenes.map((orden) => (
                    <OrdenCard
                      key={orden.id}
                      orden={orden}
                      userRole={user?.role || ""}
                      onOpenDrawer={(o) => handleOpenDrawer(o)}
                      onDiagnostico={(o) => {
                        setSelectedOrden(o);
                        setModalDiagnosticoOpen(true);
                      }}
                      onCambiarEstado={handleCambiarEstadoInline}
                      onEliminar={(o) => {
                        setDeleteConfirmId(o.id);
                        setDeleteConfirmFolio(o.folio);
                      }}
                      onRefresh={fetchOrdenes}
                    />
                  ))}
                </div>
              </>
            );
          })()}
          <p className="mt-4 text-xs text-center" style={{ color: "var(--color-text-muted)" }}>
            {filteredOrdenes.length} de {ordenes.length} órdenes
          </p>
        </>
      )}

      {/* ── Drawer lateral ── */}
      {drawerOrdenId && (
        <OrdenDrawer
          ordenId={drawerOrdenId}
          onClose={() => setDrawerOrdenId(null)}
          onRefresh={fetchOrdenes}
          defaultTab={drawerDefaultTab}
        />
      )}

      {/* ── Modales existentes ── */}
      <ModalOrden
        isOpen={modalOrdenOpen}
        onClose={() => setModalOrdenOpen(false)}
        onSuccess={fetchOrdenes}
      />

      {selectedOrden && (
        <ModalDiagnostico
          isOpen={modalDiagnosticoOpen}
          onClose={() => { setModalDiagnosticoOpen(false); setSelectedOrden(null); }}
          onSuccess={fetchOrdenes}
          ordenId={selectedOrden.id}
          ordenFolio={selectedOrden.folio}
          dispositivo={`${selectedOrden.marcaDispositivo} ${selectedOrden.modeloDispositivo}`}
          orden={selectedOrden}
        />
      )}

      {selectedOrdenForEstado && (
        <ModalCambiarEstado
          isOpen={modalCambiarEstadoOpen}
          onClose={() => { setModalCambiarEstadoOpen(false); setSelectedOrdenForEstado(null); }}
          onSuccess={fetchOrdenes}
          onSuccessWithEstado={(nuevoEstado, notas) => ofrecerMensajeEstado(selectedOrdenForEstado, nuevoEstado, notas)}
          ordenId={selectedOrdenForEstado.id}
          folio={selectedOrdenForEstado.folio}
          estadoActual={selectedOrdenForEstado.estado}
        />
      )}

      {/* Confirmación eliminar — solo super_admin */}
      {deleteConfirmId && (
        <div className="fixed inset-0 z-[500] flex items-center justify-center" style={{ background: "rgba(0,0,0,0.6)" }}>
          <div className="rounded-xl p-8 max-w-sm w-full mx-4" style={{ background: "var(--color-bg-surface)", boxShadow: "var(--shadow-xl)", border: "1px solid var(--color-border)" }}>
            <div className="text-center mb-6">
              <div className="w-14 h-14 rounded-full flex items-center justify-center mx-auto mb-4" style={{ background: "var(--color-danger-bg)" }}>
                <Trash2 size={24} style={{ color: "var(--color-danger)" }} />
              </div>
              <h3 className="text-lg font-bold mb-2" style={{ color: "var(--color-text-primary)" }}>
                Eliminar orden de servicio
              </h3>
              <p className="text-sm" style={{ color: "var(--color-text-secondary)" }}>
                ¿Eliminar la orden{" "}
                <span className="font-semibold" style={{ fontFamily: "var(--font-mono)", color: "var(--color-text-primary)" }}>
                  {deleteConfirmFolio}
                </span>
                ? Esta acción es permanente.
              </p>
            </div>
            <div className="flex gap-3">
              <button
                onClick={() => setDeleteConfirmId(null)}
                disabled={deleting}
                className="flex-1 py-2 rounded-lg text-sm font-medium"
                style={{ background: "var(--color-bg-elevated)", color: "var(--color-text-secondary)", border: "1px solid var(--color-border)" }}
              >
                Cancelar
              </button>
              <button
                onClick={handleEliminarOrden}
                disabled={deleting}
                className="flex-1 py-2 rounded-lg text-sm font-bold"
                style={{ background: "var(--color-danger)", color: "#fff", opacity: deleting ? 0.7 : 1 }}
              >
                {deleting ? "Eliminando..." : "Sí, eliminar"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
