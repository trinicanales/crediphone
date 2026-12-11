/**
 * Búsqueda tolerante para pantallas (decisión de Trini 2026-12-11). Es la MISMA regla que las funciones
 * de la base (pt_score / pt_palabra en la migración fase102), para que el resultado no cambie según
 * dónde se filtre:
 *  - ignora mayúsculas, acentos y espacios repetidos;
 *  - busca por palabras sueltas en cualquier orden ("roldan bryan");
 *  - acepta una letra mal escrita ("brian rodan" encuentra "Bryan Roldan");
 *  - teléfono parcial o escrito con guiones, paréntesis o lada (+52);
 *  - ordena por parecido (1 = exacto).
 */

/** minúsculas, sin acentos, sin espacios repetidos ni en los extremos */
export function normalizar(texto: string | null | undefined): string {
  return (texto ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** solo dígitos, para comparar teléfonos escritos de cualquier forma */
export function digitos(texto: string | null | undefined): string {
  return (texto ?? "").replace(/\D/g, "");
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  const m = a.length;
  const n = b.length;
  if (!m) return n;
  if (!n) return m;
  let previa = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const actual = [i];
    for (let j = 1; j <= n; j++) {
      actual[j] = Math.min(previa[j] + 1, actual[j - 1] + 1, previa[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    previa = actual;
  }
  return previa[n];
}

/** similitud por trigramas, igual que pg_trgm */
function trigramas(palabra: string): Set<string> {
  const p = `  ${palabra} `;
  const s = new Set<string>();
  for (let i = 0; i < p.length - 2; i++) s.add(p.slice(i, i + 3));
  return s;
}
function similitud(a: string, b: string): number {
  const A = trigramas(a);
  const B = trigramas(b);
  let comunes = 0;
  A.forEach((t) => { if (B.has(t)) comunes++; });
  return comunes / (A.size + B.size - comunes);
}

/** Parecido de UNA palabra buscada contra UNA palabra del texto: 0 = no coincide, 1 = igual */
function puntajePalabra(tok: string, pal: string): number {
  const l = tok.length;
  if (pal === tok) return 1;
  if (pal.startsWith(tok)) return 0.95;
  if (pal.includes(tok)) return 0.8;
  if (l >= 4 && pal.length <= 40) {
    const tol = l <= 6 ? 1 : 2;
    let d = levenshtein(tok, pal.slice(0, l));
    if (d <= tol) return 0.6 - 0.05 * d;
    d = levenshtein(tok, pal);
    if (d <= tol) return 0.65 - 0.05 * d;
    if (similitud(tok, pal) >= 0.5) return 0.5;
  }
  return 0;
}

/** Quita lo que estorba de un teléfono tecleado: guiones, paréntesis, +52 */
function limpiarConsulta(q: string): string {
  let s = q.replace(/[()+]/g, " ");
  s = s.replace(/(\d)[-.](\d)/g, "$1$2").replace(/(\d)[-.](\d)/g, "$1$2");
  return s.trim().replace(/^52\s+(?=\d{3})/, "");
}

/**
 * Puntaje de la consulta contra los textos (todas las palabras deben coincidir) y los teléfonos.
 * 0 = no coincide; consulta vacía = 1.
 */
export function puntaje(
  consulta: string,
  textos: Array<string | null | undefined>,
  telefonos: Array<string | null | undefined> = []
): number {
  const q = normalizar(limpiarConsulta(consulta ?? ""));
  if (!q) return 1;
  const palabras = normalizar(textos.filter(Boolean).join(" ")).split(" ");
  const tels = telefonos.map((t) => digitos(t)).filter(Boolean);

  let total = 0;
  const tokens = q.split(" ");
  for (const tok of tokens) {
    let mejor = 0;
    if (/^\d+$/.test(tok) && tok.length >= 3) {
      for (const t of tels) {
        if (t.includes(tok) || (tok.length >= 10 && t.includes(tok.slice(-10)))) mejor = 0.9;
      }
    }
    for (const pal of palabras) {
      const s = puntajePalabra(tok, pal);
      if (s > mejor) mejor = s;
    }
    if (mejor === 0) return 0;
    total += mejor;
  }
  return total / tokens.length;
}

/** ¿Coincide la consulta? (mismo criterio que `puntaje`) */
export function coincide(
  consulta: string,
  textos: Array<string | null | undefined>,
  telefonos: Array<string | null | undefined> = []
): boolean {
  return puntaje(consulta, textos, telefonos) > 0;
}

/** Filtra y ordena por parecido (más parecido primero). Sin consulta devuelve la lista tal cual. */
export function filtrarPorParecido<T>(
  items: T[],
  consulta: string,
  textos: (item: T) => Array<string | null | undefined>,
  telefonos: (item: T) => Array<string | null | undefined> = () => []
): T[] {
  if (!normalizar(limpiarConsulta(consulta ?? ""))) return items;
  return items
    .map((item, i) => ({ item, i, p: puntaje(consulta, textos(item), telefonos(item)) }))
    .filter((x) => x.p > 0)
    .sort((a, b) => b.p - a.p || a.i - b.i)
    .map((x) => x.item);
}
