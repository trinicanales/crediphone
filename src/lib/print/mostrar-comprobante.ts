/**
 * Pide mostrar el comprobante de un cobro. Lo atiende <ComprobanteHost />, montado en el layout del
 * dashboard: así el comprobante no desaparece cuando la pantalla que cobró se desmonta (p. ej. el
 * panel de anticipos se quita en cuanto la orden pasa a "entregado").
 */
import type { DatosComprobante } from "./comprobante";

export type PeticionComprobante = Omit<DatosComprobante, "empresaNombre">;

export const EVENTO_COMPROBANTE = "crediphone:comprobante";

export function mostrarComprobante(datos: PeticionComprobante): void {
  window.dispatchEvent(new CustomEvent<PeticionComprobante>(EVENTO_COMPROBANTE, { detail: datos }));
}
