// Choix des six films. Fonctions pures : aucune requête ici.
export const normaliser = s => (s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
  .replace(/œ/g, "oe").replace(/[^a-z0-9]+/g, " ").trim();

const contient = (texte, morceau) => morceau.length > 0 && ` ${texte} `.includes(` ${morceau} `);

/** Vrai si un texte parle du film. Un titre court ou d'un seul mot exige aussi le nom d'un cinéaste. */
export function parleDe(texte, film) {
  const t = normaliser(texte);
  const noms = (film.director ?? "").split(/,| et /).map(n => normaliser(n).split(" ").pop()).filter(Boolean);
  return [film.title, ...(film.aliases ?? [])].map(normaliser).some(titre => {
    if (!contient(t, titre)) return false;
    const fragile = titre.split(" ").length === 1 || titre.length < 9;
    return !fragile || noms.some(n => contient(t, n));
  });
}

// Uniquement des mots sans ambiguïté : dans le doute, un article compte comme neutre.
const POSITIF = /\b(chef d oeuvre|coup de coeur|bouleversant|bouleversante|eblouissant|eblouissante|magnifique|splendide|formidable|remarquable|sublime|meilleur|genereux|seduit|conquis)\b/;
const NEGATIF = /\b(decoit|decevant|decevante|catastrophe|rate|ratee|laid|laide|navet|ennuyeux|poussif|merite mieux|indigeste)\b/;

/** -1, 0 ou 1. */
export function ton(texte) {
  const t = normaliser(texte);
  if (NEGATIF.test(t)) return -1;
  return POSITIF.test(t) ? 1 : 0;
}

export function noter(film, articles, { maintenant, coupsDeCoeur = [], precedents = [] }) {
  const why = [];
  // Avis du public : moyenne pondérée, pour qu'un 10/10 à trois votes ne gagne pas.
  const n = film.voteCount ?? 0, moy = film.voteAverage ?? 0;
  const public_ = (n * moy + 40 * 6.3) / (n + 40);
  let score = Math.max(0, Math.min(1, (public_ - 5) / 3.5)) * 0.45;
  if (n >= 40 && moy >= 7.2) why.push(`${moy.toFixed(1).replace(".", ",")}/10 selon le public`);

  // Presse : chaque source compte une fois.
  const parSource = new Map();
  for (const a of articles) if (parleDe(a.title, film))
    parSource.set(a.source, (parSource.get(a.source) ?? 0) + 1 + ton(a.title));
  for (const [source, v] of parSource) {
    if (v <= 0) { score -= 0.08; continue; }
    score += Math.min(0.2, 0.06 + 0.05 * v);
    why.push(`${source} en parle`);
  }

  const age = (maintenant - new Date(film.releaseDate)) / 864e5;
  score += 0.2 * Math.exp(-Math.max(0, age) / 21);

  const main = coupsDeCoeur.find(c => c.tmdb === film.tmdb);
  if (main) { score += main.bonus ?? 0.3; if (main.raison) why.unshift(main.raison); }
  score -= 0.12 * precedents.filter(p => p === film.id).length;
  return { ...film, score, why: why.slice(0, 3) };
}

/** Six films, deux au plus par genre principal, au moins deux sorties de la quinzaine quand c'est possible. */
export function choisir(films, maintenant, combien = 6) {
  const tries = [...films].sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  const recent = f => (maintenant - new Date(f.releaseDate)) / 864e5 <= 14;
  const pris = [], genres = {};
  const prendre = (f, strict) => {
    const g = f.genres?.[0] ?? "Autre";
    if (pris.length >= combien || pris.includes(f) || (strict && (genres[g] ?? 0) >= 2)) return;
    pris.push(f); genres[g] = (genres[g] ?? 0) + 1;
  };
  tries.filter(recent).slice(0, 2).forEach(f => prendre(f, false));
  tries.forEach(f => prendre(f, true));
  tries.forEach(f => prendre(f, false));
  return pris.sort((a, b) => b.score - a.score);
}

const MOTIFS = { "Science-Fiction": "bobine", Animation: "etoile", Documentaire: "camera", "Comédie": "popcorn",
  Romance: "coeur", Drame: "clap", Horreur: "oeil", Thriller: "oeil", "Mystère": "oeil", "Aventure": "foret", Fantastique: "etoile", Musique: "micro" };
export const motif = genres => genres.map(g => MOTIFS[g]).find(Boolean) ?? "clap";
