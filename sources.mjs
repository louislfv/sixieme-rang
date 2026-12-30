import { iso, jourISO } from "./temps.mjs";
import { motif, normaliser } from "./selection.mjs";

export async function json(url, options = {}, essais = 3) {
  for (let i = 1; ; i++) {
    try {
      const r = await fetch(url, { ...options, signal: AbortSignal.timeout(30000) });
      if (r.ok) return await r.json();
      const e = new Error(`HTTP ${r.status} sur ${new URL(url).pathname}`);
      e.definitif = r.status < 500 && r.status !== 429;
      throw e;
    } catch (e) {
      if (e.definitif || i >= essais) throw e;
      await new Promise(f => setTimeout(f, i * 1500));
    }
  }
}

// ---------- TMDB : films, avis du public, bandes-annonces ----------
const TMDB = "https://api.themoviedb.org/3";
const TEINTES = ["#C8262B", "#E0792B", "#2F6F8F", "#3C6E50", "#7A3B5E", "#B98A1D"];

export function versFilm(d) {
  const fr = d.release_dates?.results?.find(r => r.iso_3166_1 === "FR")?.release_dates ?? [];
  const sortie = fr.filter(r => r.type === 3 || r.type === 2).map(r => r.release_date.slice(0, 10)).sort()[0];
  const crew = d.credits?.crew ?? [], genres = (d.genres ?? []).map(g => g.name);
  const video = (d.videos?.results ?? []).filter(v => v.site === "YouTube" && v.type === "Trailer")
    .sort((a, b) => (b.iso_639_1 === "fr") - (a.iso_639_1 === "fr"))[0];
  const court = d.title.split(/ [:–-] /)[0];
  const aliases = [d.original_title, normaliser(court).split(" ").length > 1 ? court : null].filter(x => x && x !== d.title);
  return {
    id: `tmdb-${d.id}`, tmdb: d.id, title: d.title, aliases: [...new Set(aliases)],
    director: crew.filter(c => c.job === "Director").map(c => c.name).join(", "),
    cast: (d.credits?.cast ?? []).slice(0, 6).map(c => c.name),
    runtime: d.runtime || null, genres, releaseDate: sortie ?? d.release_date, synopsis: d.overview ?? "",
    posterURL: d.poster_path ? `https://image.tmdb.org/t/p/w780${d.poster_path}` : null,
    trailerURL: video ? `https://www.youtube.com/watch?v=${video.key}` : null,
    tint: TEINTES[d.id % TEINTES.length], motif: motif(genres),
    voteAverage: d.vote_average, voteCount: d.vote_count, origine: d.release_date,
    ratings: d.vote_count >= 10 ? [{ source: "Public TMDB", value: Math.round(d.vote_average * 10) / 10, outOf: 10,
      url: `https://www.themoviedb.org/movie/${d.id}` }] : [],
  };
}

export async function films(jeton, reference) {
  // Clé courte (32 caractères) dans l'adresse, jeton long en en-tête : les deux conviennent.
  const courte = jeton.trim().length === 32;
  const o = courte ? {} : { headers: { Authorization: `Bearer ${jeton.trim()}` } };
  const cle = courte ? `&api_key=${jeton.trim()}` : "";
  const de = jourISO(reference - 45 * 864e5), a = jourISO(+reference + 2 * 864e5);
  const ids = new Set();
  for (let page = 1; page <= 4; page++) {
    const q = new URLSearchParams({ language: "fr-FR", region: "FR", with_release_type: "2|3", sort_by: "popularity.desc",
      "release_date.gte": de, "release_date.lte": a, page });
    const r = await json(`${TMDB}/discover/movie?${q}${cle}`, o);
    r.results.forEach(f => ids.add(f.id));
    if (page >= r.total_pages) break;
  }
  const liste = [];
  for (const id of ids)
    liste.push(versFilm(await json(`${TMDB}/movie/${id}?language=fr-FR&append_to_response=credits,videos,release_dates&include_video_language=fr,en${cle}`, o)));
  // Écarte les ressorties, les courts et les fiches sans synopsis français.
  const annee = +jourISO(reference).slice(0, 4);
  return liste.filter(f => f.synopsis && (f.runtime ?? 90) >= 60 && f.releaseDate >= de && f.releaseDate <= a
    && +(f.origine || `${annee}`).slice(0, 4) >= annee - 2);
}

// ---------- Presse : flux RSS publics ----------
export const FLUX = [
  { source: "Le Masque et la Plume", url: "https://radiofrance-podcast.net/podcast09/podcast_c266b241-3ed9-47ed-912f-4eabdc2f0275.xml" },
  { source: "Télérama", url: "https://www.telerama.fr/rss/cinema.xml" },
];
const texte = s => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
  .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&").trim();
export function lireRSS(xml, source, depuis) {
  return [...xml.matchAll(/<item[\s>][\s\S]*?<\/item>/g)].map(([bloc]) => ({ source,
    title: texte(bloc.match(/<title>([\s\S]*?)<\/title>/)?.[1] ?? ""),
    date: new Date(bloc.match(/<pubDate>([\s\S]*?)<\/pubDate>/)?.[1] ?? 0) })).filter(a => a.title && a.date >= depuis);
}
export async function presse(depuis, journal) {
  const tout = [];
  for (const f of FLUX) try {
    const r = await fetch(f.url, { signal: AbortSignal.timeout(30000) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    tout.push(...lireRSS(await r.text(), f.source, depuis));
  } catch (e) { journal(`Presse, ${f.source} : ${e.message}`); }
  return tout;
}

// ---------- Séances (International Showtimes, sous licence) ----------
const IS = "https://api.internationalshowtimes.com/v5";
async function toutesLesPages(chemin, params, cle, champ) {
  const tout = []; let jeton = null;
  do {
    const q = new URLSearchParams(params); if (jeton) q.set("page_token", jeton);
    const r = await json(`${IS}${chemin}?${q}`, { headers: { "X-Api-Key": cle } });
    tout.push(...(r[champ] ?? [])); jeton = r.meta_info?.next_page_token ?? null;
  } while (jeton);
  return tout;
}
const VO = l => !!l && !/^fr/i.test(l);
export function versSeance(s, filmID) {
  const format = s.is_imax ? "IMAX" : s.is_3d ? "3D" : null;
  return { filmID, start: iso(s.start_at), version: s.language ? (VO(s.language) ? "VOST" : "VF") : null, format, bookingURL: s.booking_link || null };
}
/** L'app rapproche elle-même ses cinémas de cette liste (Cinema.rapprocher). */
export async function seances(cle, selection, maintenant) {
  const parCinema = {}, fin = +maintenant + 14 * 864e5;
  for (const f of selection) {
    if (!f.tmdb) continue;
    const m = (await json(`${IS}/movies/?tmdb_id=${f.tmdb}&countries=FR&include_upcomings=true`, { headers: { "X-Api-Key": cle } })).movies?.[0];
    if (!m) continue;
    const liste = await toutesLesPages("/showtimes/", { movie_id: m.id, countries: "FR", time_from: iso(maintenant), time_to: iso(fin) }, cle, "showtimes");
    for (const s of liste) {
      const t = +new Date(s.start_at);
      if (s.cinema_id && t >= +maintenant && t <= fin) (parCinema[s.cinema_id] ??= []).push(versSeance(s, f.id));
    }
  }
  for (const l of Object.values(parCinema)) l.sort((a, b) => a.start.localeCompare(b.start));
  const cinemas = (await toutesLesPages("/cinemas/", { countries: "FR", fields: "id,name,location" }, cle, "cinemas"))
    .map(c => ({ id: String(c.id), nom: c.name, lat: +c.location?.lat, lon: +c.location?.lon })).filter(c => c.nom && c.lat && c.lon);
  // Une salle sans séance pour les six films garde une fiche vide : l'app sait alors qu'il n'y a rien à voir.
  for (const c of cinemas) parCinema[c.id] ??= [];
  return { parCinema, cinemas };
}
