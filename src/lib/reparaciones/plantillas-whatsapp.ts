/**
 * CATÁLOGO ÚNICO de mensajes de WhatsApp para reparaciones.
 *
 * Todas las pantallas (stepper de estado, ficha de seguimiento del dashboard, botones de la orden,
 * Centro de Mensajes) piden el texto aquí. Así un texto corregido se corrige en todas partes.
 *
 * Criterio de redacción (aprobado por Trini, 2026-12-21):
 *  - La noticia va primero, en una frase natural; nada de etiquetas tipo formulario.
 *  - Cada mensaje lleva solo lo que ese aviso necesita: equipo y folio siempre; falla, dinero, horario
 *    y dirección solo donde sirven.
 *  - Tono según lo que se avisa:
 *      BREVE Y CÁLIDO       → diagnóstico, aprobado, esperando piezas, en reparación, entregado
 *      AMABLE CON DATOS     → presupuesto, listo, 15 días, presupuesto sin respuesta, no reparable, cancelado
 *      FORMAL E INSTITUCIONAL (usted) → 30, 60 y 90 días, no reparable sin recoger
 *
 * Plazo de almacenaje: 30 días sin cargo (decisión vigente). Los textos NO muestran monto de cargo.
 * Los textos de 60/90 días y de "no reparable sin recoger" son BORRADOR LEGAL: no se sugieren solos
 * hasta que el abogado los revise (ver PLANTILLAS_BORRADOR_LEGAL).
 */

export type ClavePlantilla =
  | "diagnostico"
  | "presupuesto"
  | "presupuesto_recordatorio"
  | "aprobado"
  | "esperando_piezas"
  | "en_reparacion"
  | "listo"
  | "listo_15"
  | "listo_30"
  | "listo_60"
  | "listo_90"
  | "entregado"
  | "no_reparable"
  | "no_reparable_aviso"
  | "cancelado";

export interface DatosMensaje {
  nombreCliente: string;
  marca: string;
  modelo: string;
  folio: string;
  /** Falla reportada por el cliente, con sus palabras. */
  falla?: string | null;
  /** Diagnóstico del técnico (motivo, qué se encontró). */
  diagnostico?: string | null;
  /** Trabajo realizado (piezas cambiadas o, si no hay, el diagnóstico). */
  trabajo?: string | null;
  /** Dinero: total del servicio y anticipos vigentes. */
  total?: number | null;
  anticipos?: number | null;
  /** Días que lleva la orden en el estado actual (para seguimientos). */
  diasEnEstado?: number | null;
  fechaRecepcion?: Date | string | null;
  fechaEstimada?: Date | string | null;
  /** Nota libre del empleado al cambiar de estado. */
  nota?: string | null;
  /** Texto de garantía, p. ej. "90 días (30 días si la pantalla es Incell)". */
  garantia?: string | null;
  /** Enlace público de seguimiento (siempre de producción). */
  enlace?: string | null;
  negocio: {
    nombre: string;
    direccion?: string | null;
    telefono?: string | null;
    horario?: string | null;
  };
}

/** Días de almacenaje sin cargo (decisión vigente: 30). */
export const DIAS_SIN_CARGO = 30;
export const HORARIO_POR_DEFECTO = "Lunes a Sábado, de 9:00 AM a 9:00 PM";

/** Textos con lenguaje legal (disposición, abandono, baja): esperan validación del abogado. */
export const PLANTILLAS_BORRADOR_LEGAL: ClavePlantilla[] = ["listo_60", "listo_90", "no_reparable_aviso"];

// ─── Utilidades ──────────────────────────────────────────────────────────────

const dinero = (n: number) => `$${n.toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function fechaLarga(f?: Date | string | null): string | null {
  if (!f) return null;
  const d = new Date(f);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString("es-MX", { day: "numeric", month: "long", year: "numeric", timeZone: "America/Mexico_City" });
}

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;
const diasLabel = (n: number) => plural(n, "día", "días");
const limpio = (t?: string | null) => (t ?? "").trim();
const unir = (lineas: (string | null | false | undefined)[]) =>
  lineas.filter((l): l is string => typeof l === "string").join("\n").replace(/\n{3,}/g, "\n\n").trim();

const equipo = (d: DatosMensaje) => `${limpio(d.marca)} ${limpio(d.modelo)}`.trim() || "equipo";
/** "Motorola Moto g15 (folio ORD-…)" */
const refEquipo = (d: DatosMensaje) => `${equipo(d)} (folio ${d.folio})`;
const diasTexto = (d: DatosMensaje) => Math.max(0, Math.round(d.diasEnEstado ?? 0));

function saldoDe(d: DatosMensaje) {
  const total = d.total ?? 0;
  const anticipos = d.anticipos ?? 0;
  return { total, anticipos, saldo: Math.max(0, total - anticipos) };
}

// ─── Bloques ─────────────────────────────────────────────────────────────────

/** Línea de dinero para mensajes amables. */
function dineroLinea(d: DatosMensaje): string | null {
  const { total, anticipos, saldo } = saldoDe(d);
  if (total <= 0) return null;
  if (saldo <= 0) return `💰 Total ${dinero(total)} · ✅ ya está totalmente pagado`;
  if (anticipos > 0) return `💰 Total ${dinero(total)} · Anticipo -${dinero(anticipos)} · *Saldo a pagar: ${dinero(saldo)}*`;
  return `💰 Total ${dinero(total)} · *Saldo a pagar: ${dinero(saldo)}*`;
}

/** Línea de dinero para avisos formales. */
function dineroFormal(d: DatosMensaje): string | null {
  const { total, anticipos, saldo } = saldoDe(d);
  if (total <= 0) return null;
  if (saldo <= 0) return `Servicio totalmente pagado (${dinero(total)}).`;
  return anticipos > 0
    ? `Saldo pendiente: ${dinero(saldo)} (total ${dinero(total)}, anticipo ${dinero(anticipos)}).`
    : `Saldo pendiente: ${dinero(saldo)} (total ${dinero(total)}).`;
}

/** "de Lunes a Sábado, de 9:00 AM a 9:00 PM, en <dirección>" */
function dondeCuando(d: DatosMensaje): string {
  const horario = limpio(d.negocio.horario) || HORARIO_POR_DEFECTO;
  const dir = limpio(d.negocio.direccion);
  return dir ? `de ${horario}, en ${dir}` : `de ${horario}`;
}

/** Línea de contacto para avisos formales. */
function contactoFormal(d: DatosMensaje): string {
  const n = d.negocio;
  const partes = [
    limpio(n.direccion) && `📍 ${limpio(n.direccion)}`,
    `🕘 ${limpio(n.horario) || HORARIO_POR_DEFECTO}`,
    limpio(n.telefono) && `📞 ${limpio(n.telefono)}`,
  ].filter(Boolean);
  return partes.join(" · ");
}

const saludo = (d: DatosMensaje, emoji = "") => `Hola *${limpio(d.nombreCliente) || "cliente"}*${emoji ? ` ${emoji}` : ""}`;
const estimado = (d: DatosMensaje) => `Estimado(a) *${limpio(d.nombreCliente) || "cliente"}*:`;
const firma = (d: DatosMensaje) => `📱 ${d.negocio.nombre}`;
const firmaFormal = (d: DatosMensaje) => `Atentamente, ${d.negocio.nombre}`;
const lineaNota = (d: DatosMensaje) => (limpio(d.nota) ? `📝 ${limpio(d.nota)}` : null);
const lineaEnlace = (d: DatosMensaje) => (d.enlace ? `🔎 Seguimiento: ${d.enlace}` : null);
const ignorarSiYa = "Si ya pasaste por tu equipo, ignora este mensaje.";
const ignorarFormal = "Si ya recogió su equipo, ignore este aviso.";
const lineaGarantia = (d: DatosMensaje) => (limpio(d.garantia) ? `🛡️ Garantía: ${limpio(d.garantia)}` : null);
const trabajo = (d: DatosMensaje) => limpio(d.trabajo) || limpio(d.diagnostico);

// ─── Plantillas ──────────────────────────────────────────────────────────────

const PLANTILLAS: Record<ClavePlantilla, (d: DatosMensaje) => string> = {
  // ── BREVE Y CÁLIDO ────────────────────────────────────────────────────────
  diagnostico: (d) =>
    unir([
      saludo(d, "👋"),
      "",
      `Ya comenzamos el *diagnóstico* de tu ${refEquipo(d)}. Te avisamos en cuanto tengamos el resultado y el presupuesto.`,
      lineaNota(d),
      "",
      lineaEnlace(d),
      "",
      firma(d),
    ]),

  aprobado: (d) =>
    unir([
      saludo(d, "✅"),
      "",
      `Registramos tu autorización para reparar tu ${refEquipo(d)}.${fechaLarga(d.fechaEstimada) ? ` Entrega estimada: ${fechaLarga(d.fechaEstimada)}.` : ""} Te avisamos cuando esté listo.`,
      lineaNota(d),
      "",
      firma(d),
    ]),

  esperando_piezas: (d) =>
    unir([
      saludo(d, "⏳"),
      "",
      `Tu ${refEquipo(d)} está en espera de una pieza que ya pedimos al proveedor. En cuanto llegue continuamos con la reparación y te avisamos.`,
      "",
      fechaLarga(d.fechaEstimada) && `📅 Fecha estimada: ${fechaLarga(d.fechaEstimada)}`,
      lineaNota(d),
      "",
      lineaEnlace(d),
      "",
      firma(d),
    ]),

  en_reparacion: (d) =>
    unir([
      saludo(d, "🔧"),
      "",
      `Tu ${refEquipo(d)} ya está en reparación.${fechaLarga(d.fechaEstimada) ? ` Entrega estimada: ${fechaLarga(d.fechaEstimada)}.` : ""} Te avisamos en cuanto esté listo.`,
      lineaNota(d),
      "",
      firma(d),
    ]),

  entregado: (d) =>
    unir([
      saludo(d, "🎉"),
      "",
      `Tu ${refEquipo(d)} fue entregado. ¡Gracias por confiar en nosotros!`,
      "",
      limpio(d.garantia)
        ? `🛡️ Garantía: ${limpio(d.garantia)}. Si tienes algún problema con el servicio, escríbenos o pasa con tu folio.`
        : "Si tienes algún problema con el servicio, escríbenos o pasa con tu folio.",
      lineaNota(d),
      "",
      firma(d),
    ]),

  // ── AMABLE CON DATOS ──────────────────────────────────────────────────────
  presupuesto: (d) =>
    unir([
      saludo(d, "👋"),
      "",
      `Ya tenemos el *presupuesto* de tu ${refEquipo(d)}:`,
      "",
      limpio(d.falla) && `🔧 Falla: ${limpio(d.falla)}`,
      limpio(d.diagnostico) && `🔍 Diagnóstico: ${limpio(d.diagnostico)}`,
      dineroLinea(d) ?? "💰 El monto exacto te lo confirmamos en cuanto tengamos el costo de la pieza.",
      fechaLarga(d.fechaEstimada) && `📅 Entrega estimada: ${fechaLarga(d.fechaEstimada)}`,
      "",
      `Sin tu autorización no iniciamos la reparación. ¿Lo autorizas? Respóndenos *SÍ* o *NO*${d.enlace ? ", o decide aquí:" : "."}`,
      d.enlace,
      lineaNota(d),
      "",
      firma(d),
    ]),

  presupuesto_recordatorio: (d) =>
    unir([
      saludo(d, "👋"),
      "",
      `Hace ${diasLabel(diasTexto(d))} te enviamos el presupuesto de tu ${refEquipo(d)} y seguimos esperando tu respuesta; sin ella no podemos continuar.`,
      "",
      dineroLinea(d),
      "",
      "¿Lo autorizas? Respóndenos *SÍ* o *NO*. Si tienes dudas del precio, con gusto las resolvemos.",
      d.enlace,
      "",
      "Si ya nos respondiste, ignora este mensaje.",
      firma(d),
    ]),

  listo: (d) =>
    unir([
      saludo(d, "✨"),
      "",
      `¡Tu ${refEquipo(d)} ya está *listo para entrega*!`,
      "",
      trabajo(d) && `✅ Servicio: ${trabajo(d)}`,
      dineroLinea(d),
      lineaGarantia(d),
      lineaNota(d),
      "",
      `Pasa por él ${dondeCuando(d)}. Tienes ${DIAS_SIN_CARGO} días para recogerlo sin cargo por almacenaje.`,
      "",
      firma(d),
    ]),

  listo_15: (d) =>
    unir([
      saludo(d, "😊"),
      "",
      `Te extrañamos: tu ${refEquipo(d)} lleva ${diasLabel(diasTexto(d))} listo esperándote.`,
      "",
      dineroLinea(d),
      "",
      `Aún tienes ${diasLabel(Math.max(0, DIAS_SIN_CARGO - diasTexto(d)))} para recogerlo sin cargo por almacenaje. Te esperamos ${dondeCuando(d)}.`,
      "",
      ignorarSiYa,
      firma(d),
    ]),

  no_reparable: (d) =>
    unir([
      saludo(d, "😔"),
      "",
      `Lamentamos avisarte que tu ${refEquipo(d)} *no pudo repararse*.`,
      "",
      limpio(d.diagnostico) && `🔍 Motivo: ${limpio(d.diagnostico)}`,
      "",
      `Pasa por él y te explicamos el detalle${saldoDe(d).anticipos > 0 ? ` y lo relacionado con tu anticipo de ${dinero(saldoDe(d).anticipos)}` : ""}. Te esperamos ${dondeCuando(d)}.`,
      lineaNota(d),
      "",
      firma(d),
    ]),

  cancelado: (d) =>
    unir([
      saludo(d),
      "",
      `Tu orden de servicio del ${refEquipo(d)} fue *cancelada*.`,
      "",
      `Pasa por tu equipo${saldoDe(d).anticipos > 0 ? ` y te explicamos cómo queda tu anticipo de ${dinero(saldoDe(d).anticipos)}` : ""}. Te esperamos ${dondeCuando(d)}.`,
      lineaNota(d),
      "",
      firma(d),
    ]),

  // ── FORMAL E INSTITUCIONAL ────────────────────────────────────────────────
  listo_30: (d) =>
    unir([
      `*AVISO — ${d.negocio.nombre}*`,
      "",
      estimado(d),
      "",
      `Le informamos que su ${refEquipo(d)}, reparado desde hace *${diasLabel(diasTexto(d))}*, no ha sido recogido y venció el plazo de ${DIAS_SIN_CARGO} días sin cargo por almacenaje.`,
      "",
      dineroFormal(d),
      "",
      "A partir de esta fecha puede aplicar un cargo por almacenaje, conforme a los términos del servicio aceptados al ingresar el equipo. Le pedimos pasar por él a la brevedad o contactarnos si requiere otra opción de entrega.",
      "",
      contactoFormal(d),
      "",
      ignorarFormal,
      firmaFormal(d),
    ]),

  listo_60: (d) =>
    unir([
      `*SEGUNDO AVISO — ${d.negocio.nombre}*`,
      "",
      estimado(d),
      "",
      `Su ${refEquipo(d)} lleva *${diasLabel(diasTexto(d))}* reparado y sin recoger, y no hemos logrado comunicarnos con usted.`,
      "",
      dineroFormal(d),
      "",
      "Le solicitamos recoger su equipo o contactarnos para acordar su entrega. De continuar sin respuesta, el equipo podría quedar sujeto a disposición conforme a los términos del servicio aceptados al ingresarlo.",
      "",
      contactoFormal(d),
      "",
      ignorarFormal,
      firmaFormal(d),
    ]),

  listo_90: (d) =>
    unir([
      `*ÚLTIMO AVISO — ${d.negocio.nombre}*`,
      "",
      estimado(d),
      "",
      `Su ${refEquipo(d)}${fechaLarga(d.fechaRecepcion) ? `, ingresado el ${fechaLarga(d.fechaRecepcion)},` : ""} lleva *${diasLabel(diasTexto(d))}* listo para entrega sin respuesta a nuestros avisos anteriores.`,
      "",
      dineroFormal(d),
      "",
      "De no recogerlo o comunicarse con nosotros, el equipo podrá considerarse abandonado y quedar sujeto a disposición, conforme a los términos del servicio aceptados al ingresarlo. Le pedimos acudir o responder este mensaje a la brevedad.",
      "",
      contactoFormal(d),
      "",
      firmaFormal(d),
    ]),

  no_reparable_aviso: (d) =>
    unir([
      `*AVISO — ${d.negocio.nombre}*`,
      "",
      estimado(d),
      "",
      `Hace ${diasLabel(diasTexto(d))} le informamos que su ${refEquipo(d)} no pudo repararse. El equipo continúa en nuestras instalaciones.`,
      "",
      "Antes de proceder a su baja, le damos la oportunidad de recogerlo, por si desea conservarlo o extraer su información. De no recibir respuesta, el equipo podrá ser dado de baja o desechado conforme a los términos del servicio aceptados al ingresarlo.",
      "",
      contactoFormal(d),
      "",
      ignorarFormal,
      firmaFormal(d),
    ]),
};

// ─── API pública ─────────────────────────────────────────────────────────────

export function construirMensaje(clave: ClavePlantilla, datos: DatosMensaje): string {
  return PLANTILLAS[clave](datos);
}

/** Mensaje al CAMBIAR de estado (inmediato). Devuelve null si ese estado no lleva mensaje al cliente. */
export function plantillaParaCambio(nuevoEstado: string): ClavePlantilla | null {
  switch (nuevoEstado) {
    case "diagnostico": return "diagnostico";
    case "presupuesto": return "presupuesto";
    case "aprobado": return "aprobado";
    case "esperando_piezas": return "esperando_piezas";
    case "en_reparacion": return "en_reparacion";
    case "completado":
    case "listo_entrega": return "listo";
    case "entregado": return "entregado";
    case "no_reparable": return "no_reparable";
    case "cancelado": return "cancelado";
    default: return null; // recibido, etc.: no se avisa
  }
}

/**
 * Mensaje de SEGUIMIENTO según cuánto lleva la orden en su estado actual.
 * Mientras el abogado no valide los textos de 60/90 días y de baja, `permitirBorradorLegal` es false y
 * se usa el aviso de 30 días (formal, sin lenguaje de disposición).
 */
export function plantillaSeguimiento(
  estado: string,
  diasEnEstado: number,
  opciones: { permitirBorradorLegal?: boolean } = {}
): ClavePlantilla | null {
  const legal = !!opciones.permitirBorradorLegal;
  if (estado === "listo_entrega" || estado === "completado") {
    if (diasEnEstado >= 90) return legal ? "listo_90" : "listo_30";
    if (diasEnEstado >= 60) return legal ? "listo_60" : "listo_30";
    if (diasEnEstado >= DIAS_SIN_CARGO) return "listo_30";
    if (diasEnEstado >= 15) return "listo_15";
    return "listo";
  }
  if (estado === "no_reparable") return diasEnEstado >= 15 && legal ? "no_reparable_aviso" : "no_reparable";
  if (estado === "presupuesto") return diasEnEstado >= 2 ? "presupuesto_recordatorio" : "presupuesto";
  return plantillaParaCambio(estado);
}
