/** Búsqueda tolerante: sin tildes ni mayúsculas, en cualquier orden, con plurales y errores pequeños de escritura. */

const STOP = new Set(["de", "del", "la", "el", "los", "las", "y", "en", "con", "para", "x", "o", "a", "un", "una", "al"]);

export function normalize(t: string): string {
  return t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9ñ]+/g, " ").trim();
}

/** Raíz simple del español: quita el plural (huevos → huevo, limones → limon, panes → pan). */
function stem(w: string): string {
  if (w.length > 4 && w.endsWith("es") && !/[aeiou]es$/.test(w)) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith("s")) return w.slice(0, -1);
  return w;
}

export function tokens(t: string): string[] {
  return normalize(t).split(" ").filter((w) => w && !STOP.has(w)).map(stem);
}

/** Distancia de edición (letras cambiadas, faltantes o sobrantes). */
export function distance(a: string, b: string): number {
  if (a === b) return 0;
  const prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = tmp;
    }
  }
  return prev[b.length];
}

const allowed = (w: string) => (w.length >= 7 ? 2 : w.length >= 4 ? 1 : 0);

/** Qué tan bien una palabra de la búsqueda coincide con una del nombre: 3 igual, 2 empieza igual, 1 casi igual, 0 no. */
function wordScore(q: string, w: string): number {
  if (q === w) return 3;
  if (w.startsWith(q) || (q.length >= 3 && q.startsWith(w) && w.length >= 3)) return 2;
  if (distance(q, w.slice(0, q.length + 1)) <= allowed(q) || distance(q, w) <= allowed(q)) return 1;
  // Letras cambiadas de orden en palabras cortas: "uth" → "uht"
  if (q.length === w.length && q.length >= 3 && [...q].sort().join("") === [...w].sort().join("") && distance(q, w) <= 2) return 1;
  return 0;
}

/** Puntaje de coincidencia (0 = no coincide). Cada palabra de la búsqueda debe aparecer en el nombre. */
export function matchScore(query: string, name: string): number {
  const qs = tokens(query);
  if (!qs.length) return 1;
  const ws = tokens(name);
  let total = 0.5;
  for (const q of qs) {
    const best = Math.max(0, ...ws.map((w) => wordScore(q, w)));
    if (!best) return 0;
    total += best;
  }
  total -= 0.25 * Math.max(0, ws.length - qs.length); // a igual coincidencia, primero el nombre más corto
  if (normalize(name) === normalize(query)) total += 10;
  else if (normalize(name).startsWith(normalize(query))) total += 5;
  return total;
}

/** Filtra y ordena por coincidencia. */
export function search<T>(list: T[], query: string, name: (x: T) => string): T[] {
  return list
    .map((x) => ({ x, s: matchScore(query, name(x)) }))
    .filter((r) => r.s > 0)
    .sort((a, b) => b.s - a.s)
    .map((r) => r.x);
}

/** Dos nombres probablemente son el mismo artículo (mismas palabras, o casi iguales escritos). */
export function sameItem(a: string, b: string): boolean {
  const ta = tokens(a), tb = tokens(b);
  if (!ta.length || !tb.length) return false;
  const ka = [...ta].sort().join(" "), kb = [...tb].sort().join(" ");
  if (ka === kb) return true;
  const longest = Math.max(ka.length, kb.length);
  return longest >= 5 && distance(ka, kb) <= (longest >= 10 ? 2 : 1);
}

/** Grupos de artículos que parecen repetidos. */
export function duplicateGroups<T>(list: T[], name: (x: T) => string): T[][] {
  const groups: T[][] = [];
  const used = new Set<number>();
  list.forEach((a, i) => {
    if (used.has(i)) return;
    const g = [a];
    list.forEach((b, j) => {
      if (j > i && !used.has(j) && sameItem(name(a), name(b))) {
        g.push(b);
        used.add(j);
      }
    });
    if (g.length > 1) groups.push(g);
  });
  return groups;
}
