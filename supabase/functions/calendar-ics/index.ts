// Edge Function "calendar-ics": calendario de la casa en formato iCalendar para suscribirse desde Google Calendar.
// URL: https://<proyecto>.supabase.co/functions/v1/calendar-ics?t=<enlace privado>
// Se despliega con "Verify JWT" apagado: Google no manda sesión; el enlace privado (token) es la llave.
// Lee con la llave pública (anon); la función de base de datos ics_items solo devuelve datos si el token existe.

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Alertas: 3, 2 y 1 días antes a las 9:00 y el mismo día a las 7:00 (eventos de día completo)
const ALARMS = ["-P2DT15H", "-P1DT15H", "-PT15H", "PT7H"];

interface Row { uid: string; day: string; kind: string; title: string; description: string | null }

const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
const ymd = (iso: string) => iso.replaceAll("-", "");
const next = (iso: string) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};

/** Corta líneas de más de 75 bytes como pide el estándar (RFC 5545). */
function fold(line: string): string {
  const enc = new TextEncoder();
  if (enc.encode(line).length <= 75) return line;
  const out: string[] = [];
  let cur = "";
  for (const ch of line) {
    if (enc.encode(cur + ch).length > (out.length ? 74 : 75)) {
      out.push(cur);
      cur = "";
    }
    cur += ch;
  }
  out.push(cur);
  return out.join("\r\n ");
}

function ics(rows: Row[]): string {
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
  const lines = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//casa-app//Calendario//ES", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    "X-WR-CALNAME:Casa", "X-WR-TIMEZONE:America/Bogota", "REFRESH-INTERVAL;VALUE=DURATION:PT6H", "X-PUBLISHED-TTL:PT6H",
  ];
  for (const r of rows) {
    lines.push(
      "BEGIN:VEVENT", `UID:${r.uid}@casa-app`, `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${ymd(r.day)}`, `DTEND;VALUE=DATE:${ymd(next(r.day))}`,
      `SUMMARY:${esc(r.title)}`, "TRANSP:TRANSPARENT",
    );
    if (r.description) lines.push(`DESCRIPTION:${esc(r.description)}`);
    if (r.kind === "pago" || r.kind === "mercado") {
      for (const t of ALARMS) lines.push("BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${esc(r.title)}`, `TRIGGER:${t}`, "END:VALARM");
    }
    lines.push("END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}

Deno.serve(async (req) => {
  const token = new URL(req.url).searchParams.get("t") ?? "";
  if (!UUID.test(token)) return new Response("Enlace inválido", { status: 400 });
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/ics_items`, {
    method: "POST",
    headers: { apikey: ANON, Authorization: `Bearer ${ANON}`, "Content-Type": "application/json" },
    body: JSON.stringify({ p_token: token }),
  });
  if (!res.ok) return new Response("No se pudo leer el calendario", { status: 502 });
  const rows = (await res.json()) as Row[];
  return new Response(ics(rows), {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": 'inline; filename="casa.ics"',
      "Cache-Control": "public, max-age=1800",
    },
  });
});
