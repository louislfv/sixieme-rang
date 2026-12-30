// Lancé par GitHub Actions. Écrit le dossier `public/`, que l'app lit directement.
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dernierLundi, iso, lundiSuivant } from "./temps.mjs";
import { choisir, noter } from "./selection.mjs";
import { films, presse, seances } from "./sources.mjs";

export async function construire({ maintenant, tmdb, cleSeances, site, coupsDeCoeur, journal, api = { films, presse, seances }, lire }) {
  const ancien = await lire(site, journal);
  let editions = ancien?.editions ?? [];
  const actuel = dernierLundi(maintenant), suivant = lundiSuivant(maintenant);
  const aFaire = [];
  if (!editions.some(e => e.publishedAt === iso(actuel))) aFaire.push(actuel);
  // Prête quelques heures avant, l'édition reste invisible dans l'app jusqu'à lundi 10 h pile.
  if (suivant - maintenant <= 8 * 36e5 && !editions.some(e => e.publishedAt === iso(suivant))) aFaire.push(suivant);

  for (const date of aFaire) {
    const articles = await api.presse(new Date(+date - 60 * 864e5), journal);
    const precedents = editions.flatMap(e => e.films.map(f => f.id));
    const notes = (await api.films(tmdb, date)).map(f => noter(f, articles, { maintenant: date, coupsDeCoeur, precedents }));
    const six = choisir(notes, date);
    if (six.length < 6) throw new Error(`Seulement ${six.length} films trouvés : l'édition précédente reste en ligne.`);
    editions.push({ publishedAt: iso(date), films: six.map(({ score, voteAverage, voteCount, origine, ...f }) => f) });
    journal(`Édition du ${iso(date)} : ${six.map(f => f.title).join(" · ")}`);
  }
  editions = editions.sort((a, b) => a.publishedAt.localeCompare(b.publishedAt)).slice(-4);

  let horaires = null;
  if (cleSeances) try {
    const visibles = editions.filter(e => e.publishedAt >= iso(actuel)).flatMap(e => e.films);
    const uniques = [...new Map(visibles.map(f => [f.id, f])).values()];
    horaires = await api.seances(cleSeances, uniques, maintenant);
    journal(`Séances : ${Object.values(horaires.parCinema).flat().length} horaires dans ${horaires.cinemas.length} cinémas`);
  } catch (e) { journal(`::warning::Séances indisponibles : ${e.message}`); }
  return { editions: { schema: 1, updatedAt: iso(maintenant), seancesDisponibles: !!horaires, editions }, horaires };
}

export async function lireSite(site, journal) {
  if (!site) return null;
  const r = await fetch(`${site.replace(/\/$/, "")}/editions.json`, { signal: AbortSignal.timeout(30000) });
  if (r.status === 404) { journal("Première mise en ligne."); return null; }
  if (!r.ok) throw new Error(`Lecture de l'édition en ligne : HTTP ${r.status}`);
  return r.json();
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { TMDB_TOKEN, SHOWTIMES_KEY, SITE_URL } = process.env;
  if (!TMDB_TOKEN) { console.error("TMDB_TOKEN manquant : voir LISEZMOI.md"); process.exit(1); }
  const ici = new URL("./", import.meta.url);
  const maintenant = new Date();
  const { editions, horaires } = await construire({ maintenant, tmdb: TMDB_TOKEN, cleSeances: SHOWTIMES_KEY, site: SITE_URL,
    coupsDeCoeur: JSON.parse(await readFile(new URL("coups-de-coeur.json", ici), "utf8")), journal: m => console.log(m), lire: lireSite });
  const sortie = new URL("public/", ici);
  await rm(sortie, { recursive: true, force: true });
  await mkdir(new URL("seances/", sortie), { recursive: true });
  await writeFile(new URL("editions.json", sortie), JSON.stringify(editions));
  if (horaires) await writeFile(new URL("cinemas.json", sortie), JSON.stringify(horaires.cinemas));
  for (const [id, liste] of Object.entries(horaires?.parCinema ?? {}))
    await writeFile(new URL(`seances/${id}.json`, sortie), JSON.stringify({ updatedAt: iso(maintenant), seances: liste }));
}
