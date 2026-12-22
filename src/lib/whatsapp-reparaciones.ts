/**
 * Utilidades de WhatsApp para módulo de reparaciones
 * Genera mensajes profesionales para presupuestos, notificaciones, etc.
 */

import { OrdenReparacion, OrdenReparacionDetallada } from "@/types";
import { construirMensaje } from "@/lib/reparaciones/plantillas-whatsapp";
import { datosMensajeDesdeOrden } from "@/lib/reparaciones/datos-mensaje";
import { totalACobrar } from "@/lib/reparaciones/saldo";

/**
 * Genera mensaje de WhatsApp para enviar presupuesto al cliente.
 * Delega en el catálogo único (plantillas-whatsapp.ts): el mismo texto sale desde cualquier pantalla.
 * @param trackingUrl - enlace de seguimiento (si no se pasa, se usa el público por folio)
 */
export function generarMensajePresupuesto(
  orden: OrdenReparacion | OrdenReparacionDetallada,
  trackingUrl?: string
): string {
  return construirMensaje("presupuesto", datosMensajeDesdeOrden(orden, { enlace: trackingUrl }));
}

/**
 * Genera mensaje de notificación de reparación completada (equipo listo).
 * Delega en el catálogo único.
 */
export function generarMensajeReparacionCompletada(
  orden: OrdenReparacion | OrdenReparacionDetallada
): string {
  return construirMensaje("listo", datosMensajeDesdeOrden(orden));
}

/**
 * Genera mensaje de seguimiento/recordatorio
 * @param orden - Orden en proceso
 * @returns Mensaje formateado
 */
export function generarMensajeSeguimiento(orden: OrdenReparacion | OrdenReparacionDetallada): string {
  const nombreCliente = "clienteNombre" in orden
    ? `${orden.clienteNombre} ${orden.clienteApellido || ""}`.trim()
    : "Cliente";

  const mensaje = `
📱 *ACTUALIZACIÓN DE REPARACIÓN - CREDIPHONE*

Hola *${nombreCliente}*,

Queremos mantenerte informado sobre tu dispositivo:

🆔 *Folio:* ${orden.folio}
📱 *Dispositivo:* ${orden.marcaDispositivo || "N/A"} ${orden.modeloDispositivo || ""}
📊 *Estado actual:* ${obtenerEstadoLegible(orden.estado)}

${
  orden.diagnosticoTecnico
    ? `🔍 *Última actualización:*\n${orden.diagnosticoTecnico}\n\n`
    : ""
}
🔗 *Seguimiento en tiempo real:*
${(process.env.NEXT_PUBLIC_BASE_URL || "https://crediphone.com.mx")}/reparacion/${orden.folio}

¿Tienes dudas? ¡Contáctanos!
📱 CREDIPHONE
`.trim();

  return mensaje;
}

/**
 * Convierte estado de orden a texto legible
 * @param estado - Estado de la orden
 * @returns Descripción legible del estado
 */
function obtenerEstadoLegible(
  estado: string | undefined
): string {
  const estados: Record<string, string> = {
    recibido: "📥 Recibido - En espera de diagnóstico",
    diagnostico: "🔍 En diagnóstico técnico",
    presupuesto: "💰 Presupuesto pendiente de aprobación",
    aprobado: "✅ Aprobado - Iniciando reparación",
    en_reparacion: "🔧 En proceso de reparación",
    completado: "✨ Reparación completada",
    listo_entrega: "📦 Listo para entregar",
    entregado: "🎉 Entregado al cliente",
    no_reparable: "⚠️ No reparable",
    cancelado: "❌ Cancelado",
  };

  return estados[estado || ""] || "En proceso";
}

/**
 * Genera mensaje de "listo para entrega". Delega en el catálogo único.
 * @param pdfUrl - si se pasa, se agrega el enlace al comprobante al final
 */
export function generarMensajeListoEntrega(
  orden: OrdenReparacion | OrdenReparacionDetallada,
  pdfUrl?: string,
  _diasGarantia?: number
): string {
  const mensaje = construirMensaje("listo", datosMensajeDesdeOrden(orden));
  return pdfUrl ? `${mensaje}\n\n📄 Comprobante: ${pdfUrl}` : mensaje;
}

/**
 * Genera mensaje cuando el dispositivo no es reparable. Delega en el catálogo único.
 */
export function generarMensajeNoReparable(
  orden: OrdenReparacion | OrdenReparacionDetallada
): string {
  return construirMensaje("no_reparable", datosMensajeDesdeOrden(orden));
}

/**
 * Genera mensaje de cancelación de orden. Delega en el catálogo único.
 * @param motivo - se agrega como nota del taller
 */
export function generarMensajeCancelacion(
  orden: OrdenReparacion | OrdenReparacionDetallada,
  motivo?: string
): string {
  return construirMensaje("cancelado", datosMensajeDesdeOrden(orden, { nota: motivo }));
}

/**
 * Abre WhatsApp Web con mensaje pre-llenado (reutiliza función de whatsapp-utils)
 * @param telefono - Número de teléfono (con o sin código de país)
 * @param mensaje - Mensaje a enviar
 */
export function abrirWhatsApp(telefono: string, mensaje: string): void {
  // Importar la función original si existe
  try {
    const { abrirWhatsApp: abrirWhatsAppOriginal } = require("./whatsapp-utils");
    abrirWhatsAppOriginal(telefono, mensaje);
  } catch (error) {
    // Fallback si no existe whatsapp-utils.ts
    const telefonoLimpio = telefono.replace(/\D/g, "");
    const mensajeCodificado = encodeURIComponent(mensaje);
    const url = `https://wa.me/${telefonoLimpio}?text=${mensajeCodificado}`;
    window.open(url, "_blank");
  }
}

/**
 * Genera link de WhatsApp sin abrirlo
 * @param telefono - Número de teléfono
 * @param mensaje - Mensaje
 * @returns URL de WhatsApp
 */
export function generarLinkWhatsApp(telefono: string, mensaje: string): string {
  const telefonoLimpio = telefono.replace(/\D/g, "");
  const mensajeCodificado = encodeURIComponent(mensaje);
  return `https://wa.me/${telefonoLimpio}?text=${mensajeCodificado}`;
}

// ─────────────────────────────────────────────────────────────
// FASE 27: Nuevos templates de mensajería manual
// ─────────────────────────────────────────────────────────────

/**
 * Mensaje cuando una pieza necesaria no está en stock y se está buscando
 */
export function generarMensajePiezaFaltante(
  orden: OrdenReparacion | OrdenReparacionDetallada,
  pieza?: string
): string {
  const nombreCliente = "clienteNombre" in orden
    ? `${orden.clienteNombre} ${orden.clienteApellido || ""}`.trim()
    : "Cliente";

  return `
📦 *ACTUALIZACIÓN DE TU REPARACIÓN - CREDIPHONE*

Hola *${nombreCliente}*, esperamos que te encuentres bien.

Te contactamos respecto a tu dispositivo:

📱 *Dispositivo:* ${orden.marcaDispositivo} ${orden.modeloDispositivo}
🆔 *Folio:* ${orden.folio}

Queremos informarte que ${pieza ? `la pieza *${pieza}*` : "una de las piezas necesarias"} para la reparación de tu equipo _no se encuentra disponible_ en este momento. Estamos realizando la búsqueda con nuestros proveedores para conseguirla lo antes posible.

⏳ Te notificaremos en cuanto tengamos novedades. Agradecemos mucho tu paciencia.

🔗 Puedes consultar el estado de tu reparación en cualquier momento:
${(process.env.NEXT_PUBLIC_BASE_URL || "https://crediphone.com.mx")}/reparacion/${orden.folio}

¿Tienes alguna pregunta? Con gusto te atendemos.
📱 CREDIPHONE
`.trim();
}

/**
 * Mensaje cuando la pieza fue pedida pero está tardando más de lo esperado
 */
export function generarMensajePiezaEnEspera(
  orden: OrdenReparacion | OrdenReparacionDetallada,
  diasEstimados?: number
): string {
  const nombreCliente = "clienteNombre" in orden
    ? `${orden.clienteNombre} ${orden.clienteApellido || ""}`.trim()
    : "Cliente";

  const tiempoTexto = diasEstimados
    ? `Estimamos recibirla en aproximadamente *${diasEstimados} días hábiles*.`
    : "Seguimos gestionando la entrega con nuestro proveedor.";

  return `
⏳ *ESPERA DE REFACCIÓN - CREDIPHONE*

Hola *${nombreCliente}*, gracias por tu paciencia.

Te escribimos sobre tu equipo en reparación:

📱 *Dispositivo:* ${orden.marcaDispositivo} ${orden.modeloDispositivo}
🆔 *Folio:* ${orden.folio}

La refacción que requiere tu dispositivo ya fue solicitada a nuestro proveedor, sin embargo está tomando más tiempo del previsto en llegar. ${tiempoTexto}

Lamentamos los inconvenientes que esto pueda ocasionarte. Tu equipo está seguro con nosotros y tan pronto llegue la pieza, procederemos de inmediato.

🔗 Seguimiento en línea:
${(process.env.NEXT_PUBLIC_BASE_URL || "https://crediphone.com.mx")}/reparacion/${orden.folio}

Cualquier duda estamos a tus órdenes.
📱 CREDIPHONE
`.trim();
}

/**
 * Mensaje ofreciendo descuento si el cliente recoge antes de una fecha límite
 */
export function generarMensajeDescuentoRapido(
  orden: OrdenReparacion | OrdenReparacionDetallada,
  porcentaje: number,
  fechaLimite: Date
): string {
  const nombreCliente = "clienteNombre" in orden
    ? `${orden.clienteNombre} ${orden.clienteApellido || ""}`.trim()
    : "Cliente";

  const total = totalACobrar(orden as any);
  const descuento = (total * porcentaje) / 100;
  const totalConDescuento = total - descuento;

  const fechaFormateada = fechaLimite.toLocaleDateString("es-MX", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });

  return `
🎁 *OFERTA ESPECIAL PARA TI - CREDIPHONE*

Hola *${nombreCliente}*, ¡tenemos buenas noticias!

Tu dispositivo ya está listo y queremos hacerte una oferta especial:

📱 *Dispositivo:* ${orden.marcaDispositivo} ${orden.modeloDispositivo}
🆔 *Folio:* ${orden.folio}

🏷️ *Descuento del ${porcentaje}%* si recoges antes del *${fechaFormateada}*

~~Total normal: $${total.toFixed(2)}~~
💰 *Total con descuento: $${totalConDescuento.toFixed(2)}*
✂️ Ahorras: $${descuento.toFixed(2)}

🏪 Pásate a recoger tu equipo:
CREDIPHONE - Horario: Lun-Sáb 9:00 AM - 9:00 PM

¿Tienes dudas? ¡Con gusto te atendemos!
📱 CREDIPHONE
`.trim();
}

/**
 * Mensaje formal de plazo vencido (30 días sin recoger). Delega en el catálogo único.
 * No muestra monto de cargo: el cobro de almacenaje espera la validación del abogado.
 */
export function generarMensajeAvisoAlmacenaje(
  orden: OrdenReparacion | OrdenReparacionDetallada,
  diasTranscurridos: number
): string {
  return construirMensaje("listo_30", datosMensajeDesdeOrden(orden, { diasEnEstado: diasTranscurridos }));
}

type TipoPromocion = "accesorio" | "combo" | "celular";

/**
 * Mensaje de promoción contextual según el tipo de servicio realizado
 * Solo debe enviarse a clientes que aceptaron recibir promociones
 */
export function generarMensajePromocion(
  orden: OrdenReparacion | OrdenReparacionDetallada,
  tipo: TipoPromocion,
  producto?: string
): string {
  const nombreCliente = "clienteNombre" in orden
    ? `${orden.clienteNombre} ${orden.clienteApellido || ""}`.trim()
    : "Cliente";

  const dispositivo = `${orden.marcaDispositivo} ${orden.modeloDispositivo}`.trim();

  const contenidoPorTipo: Record<TipoPromocion, { emoji: string; titulo: string; cuerpo: string }> = {
    accesorio: {
      emoji: "🛡️",
      titulo: "PROTEGE TU DISPOSITIVO",
      cuerpo: producto
        ? `Tenemos *${producto}* ideal para tu ${dispositivo}. ¡Visítanos y pregunta por nuestras opciones de protección!`
        : `Ahora que tu *${dispositivo}* está como nuevo, tenemos una selección de _fundas, cristales templados y accesorios_ para mantenerlo protegido. ¡Visítanos y elige el que más te guste!`,
    },
    combo: {
      emoji: "📦",
      titulo: "COMBO ESPECIAL PARA TI",
      cuerpo: producto
        ? `Tenemos el combo *${producto}* que incluye todo lo que necesitas para tu ${dispositivo} a un precio especial.`
        : `Tenemos _combos especiales_ que incluyen funda + cristal templado + cargador a precios muy accesibles para tu *${dispositivo}*. ¡Pregunta por las opciones disponibles!`,
    },
    celular: {
      emoji: "📱",
      titulo: "RENUEVA TU EQUIPO",
      cuerpo: producto
        ? `Tenemos el *${producto}* disponible a un precio increíble, con opciones de crédito accesible.`
        : `Si estás pensando en _renovar tu dispositivo_, tenemos una gran selección de equipos nuevos y seminuevos con opciones de crédito accesible. ¡Pásate a conocer las opciones!`,
    },
  };

  const { emoji, titulo, cuerpo } = contenidoPorTipo[tipo];

  return `
${emoji} *${titulo} - CREDIPHONE*

Hola *${nombreCliente}*, esperamos que tu dispositivo esté funcionando de maravilla.

${cuerpo}

🏪 CREDIPHONE - Horario: Lun-Sáb 9:00 AM - 9:00 PM

Si prefieres no recibir este tipo de mensajes, solo haznos saber y con gusto actualizamos tus preferencias. 😊

¡Que tengas un excelente día!
📱 CREDIPHONE
`.trim();
}
