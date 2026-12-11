/**
 * Búsqueda tolerante para pantallas: ignora mayúsculas, acentos y espacios repetidos, y busca por
 * palabras sueltas en cualquier orden ("roldan bryan" encuentra "Bryan  Roldan").
 * La comparten Órdenes, Panel técnico, POS y selectores de cliente.
 */

/** minúsculas, sin acentos, sin espacios repetidos ni en los extremos */
export function normalizar(texto: string | null | undefined): string {
  return (texto ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** solo dígitos, para comparar teléfonos escritos de cualquier forma (618-229-1309, +52 618...) */
export function digitos(texto: string | null | undefined): string {
  return (texto ?? "").replace(/\D/g, "");
}

/**
 * ¿Coincide la consulta con alguno de los textos? Todas las palabras de la consulta deben aparecer
 * (en el mismo texto combinado). Si la consulta parece teléfono (4+ dígitos) también compara por dígitos.
 */
export function coincide(consulta: string, textos: Array<string | null | undefined>, telefonos: Array<string | null | undefined> = []): boolean {
  const q = normalizar(consulta);
  if (!q) return true;

  const pajar = normalizar(textos.filter(Boolean).join(" "));
  const palabras = q.split(" ");
  if (palabras.every((p) => pajar.includes(p))) return true;

  const dq = digitos(consulta);
  if (dq.length >= 4) return telefonos.some((t) => digitos(t).includes(dq));
  return false;
}
