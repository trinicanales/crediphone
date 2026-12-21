"use client";

import type { ReactNode } from "react";
import { usePermiso } from "@/components/AuthProvider";
import type { Permiso } from "@/lib/permisos";

/**
 * Muestra a sus hijos solo si el usuario tiene el permiso.
 * Es presentación: la API vuelve a revisar el permiso en el servidor.
 *
 *   <Puede permiso="producto_eliminar"><BotonEliminar /></Puede>
 */
export function Puede({
  permiso,
  children,
  fallback = null,
}: {
  permiso: Permiso;
  children: ReactNode;
  fallback?: ReactNode;
}) {
  const ok = usePermiso(permiso);
  return <>{ok ? children : fallback}</>;
}
