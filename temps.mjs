// Heures de Paris, changements d'heure compris.
const fmt = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Paris", hourCycle: "h23",
  year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", weekday: "short" });

export function paris(date) {
  const p = Object.fromEntries(fmt.formatToParts(date).map(x => [x.type, x.value]));
  return { y: +p.year, m: +p.month, d: +p.day, h: +p.hour, min: +p.minute,
    jour: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(p.weekday) };
}

/** Instant UTC correspondant à une heure murale parisienne. */
export function depuisParis(y, m, d, h, min = 0) {
  const vise = Date.UTC(y, m - 1, d, h, min);
  let t = vise;
  for (let i = 0; i < 2; i++) {
    const p = paris(new Date(t));
    t += vise - Date.UTC(p.y, p.m - 1, p.d, p.h, p.min);
  }
  return new Date(t);
}

/** Dernier lundi 10 h (Paris) atteint à cet instant. */
export function dernierLundi(date) {
  const p = paris(date);
  let t = depuisParis(p.y, p.m, p.d - p.jour, 10);
  if (t > date) t = depuisParis(p.y, p.m, p.d - p.jour - 7, 10);
  return t;
}

export function lundiSuivant(date) {
  const p = paris(dernierLundi(date));
  return depuisParis(p.y, p.m, p.d + 7, 10);
}

export const iso = d => new Date(d).toISOString().replace(/\.\d{3}Z$/, "Z");
export const jourISO = d => { const p = paris(new Date(d)); return `${p.y}-${String(p.m).padStart(2, "0")}-${String(p.d).padStart(2, "0")}`; };
