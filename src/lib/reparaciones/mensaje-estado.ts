/**
 * Ofrece al empleado el mensaje de WhatsApp para el cliente después de cambiar el estado de una orden.
 * Lo atiende <MensajeEstadoHost />, montado en el layout del dashboard: así la ventana no se pierde
 * cuando la tarjeta que cambió el estado se desmonta (la lista se recarga y la orden cambia de grupo).
 */
import type { EstadoOrdenReparacion, OrdenReparacionDetallada } from "@/types";

export const EVENTO_MENSAJE_ESTADO = "crediphone:mensaje-estado";

export interface PeticionMensajeEstado {
  orden: OrdenReparacionDetallada;
  nuevoEstado: EstadoOrdenReparacion;
  notas?: string;
}

export function ofrecerMensajeEstado(
  orden: OrdenReparacionDetallada,
  nuevoEstado: EstadoOrdenReparacion,
  notas?: string
): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent<PeticionMensajeEstado>(EVENTO_MENSAJE_ESTADO, { detail: { orden, nuevoEstado, notas } })
  );
}
