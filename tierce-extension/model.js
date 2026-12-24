// Lecture des pages publiques et modèle de pronostic. Aucun DOM : testable avec node.
export const BASE = 'https://royaume-games.camilledugas.me';

// Le site est considéré comme non fiable : son littéral JS est converti en JSON, jamais évalué.
export function parseLiteral(src, from) {
  const scan = /"(?:\\.|[^"\\])*"|[{}[\]]/g;
  scan.lastIndex = from;
  let depth = 0, m;
  while ((m = scan.exec(src))) {
    if (m[0] === '{' || m[0] === '[') depth++;
    else if (m[0] === '}' || m[0] === ']') {
      if (--depth === 0) break;
    }
  }
  if (!m) throw new Error('Données de la page illisibles');
  const json = src.slice(from, scan.lastIndex).replace(
    /"(?:\\.|[^"\\])*"|new Date\((\d+)\)|void 0|([{,])([A-Za-z_$][\w$]*):|(?<![\w.])(-?)\.(?=\d)/g,
    (all, date, sep, key, minus) =>
      all[0] === '"' ? all
        : date !== undefined ? date
        : all === 'void 0' ? 'null'
        : key !== undefined ? `${sep}"${key}":`
        : `${minus}0.`);
  return JSON.parse(json);
}

function find(node, test) {
  if (!node || typeof node !== 'object') return null;
  if (test(node)) return node;
  for (const child of Object.values(node)) {
    const hit = find(child, test);
    if (hit) return hit;
  }
  return null;
}

export function pageData(html, test) {
  const marker = /\.data = \{/.exec(html);
  if (!marker) throw new Error('Format du site modifié : données introuvables');
  const hit = find(parseLiteral(html, marker.index + marker[0].length - 1), test);
  if (!hit) throw new Error('Format du site modifié : course introuvable');
  return hit;
}

const LABELS = { speed: 'Vitesse', start: 'Départ', stamina: 'Endurance', jumping: 'Détente',
  stride: 'Foulée', agility: 'Agilité', power: 'Puissance', mental: 'Mental' };

export function parseHorse(html) {
  const stats = {};
  for (const [key, label] of Object.entries(LABELS)) {
    const m = html.match(new RegExp(`aria-label="${label} : (\\d+) sur 100"`));
    if (!m) throw new Error(`Statistique ${label} introuvable`);
    stats[key] = +m[1];
  }
  const size = html.match(/(\d+) cm au garrot, (\d+) kg/);
  if (!size) throw new Error('Taille et poids introuvables');
  const text = html.replace(/<!--[\s\S]*?-->/g, '').replace(/<img[^>]*>/g, ' ROY ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;|\s+/g, ' ');
  const amount = label => Number((text.match(new RegExp(`${label} +([\\d  ]+?) *ROY`))?.[1] ?? '0').replace(/\D/g, ''));
  return { stats, heightCM: +size[1], weightKG: +size[2], won: amount('A fait gagner'), lost: amount('A fait perdre') };
}

// Ce que le parcours demande au cheval, d'après les descriptions de la fiche cheval.
export function trackProfile(track) {
  const n = { low_hurdle: 0, high_hurdle: 0, wide_hurdle: 0, water: 0, series: 0, mound: 0 };
  for (const o of track.obstacles) n[o.type] = (n[o.type] ?? 0) + 1;
  const share = { turf: 0, mud: 0, sand: 0, other: 0 };
  for (const s of track.segments) {
    share[s.terrain in share ? s.terrain : 'other'] += (s.to - s.from) / track.distance;
  }
  return { n, share, km: track.distance / 1700, obstacles: track.obstacles.length };
}

export function features(horse, p) {
  const s = horse.stats, v = k => s[k] / 100, { n, share } = p;
  return [
    v('speed') * share.turf * p.km,
    v('start') * (1 + p.obstacles / 18) / 2,
    v('stamina') * p.km,
    v('jumping') * (n.low_hurdle / 2 + n.high_hurdle) / 6,
    v('stride') * (n.wide_hurdle + n.water) / 6,
    v('agility') * (n.series + n.low_hurdle / 2 + share.other * 8) / 5,
    v('power') * (n.mound / 3 + share.mud + share.sand),
    v('mental') * (1 + n.water / 5) / 2,
    (horse.heightCM - 164) / 20 * n.high_hurdle / 3,
    (horse.heightCM - 164) / 20 * n.series / 3,
    (horse.weightKG - 510) / 80 * share.mud,
  ];
}

function solve(A, b) {
  const n = b.length;
  for (let i = 0; i < n; i++) {
    for (let r = i + 1; r < n; r++) {
      const f = A[r][i] / A[i][i];
      for (let c = i; c < n; c++) A[r][c] -= f * A[i][c];
      b[r] -= f * b[i];
    }
  }
  const x = Array(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let sum = b[i];
    for (let c = i + 1; c < n; c++) sum -= A[i][c] * x[c];
    x[i] = sum / A[i][i];
  }
  return x;
}

const dot = (a, b) => a.reduce((t, v, i) => t + v * b[i], 0);
const mean = a => a.reduce((t, v) => t + v, 0) / a.length;

// Régression ridge sur les temps d'arrivée, centrés course par course.
export function train(races, lambda = 0.3) {
  const rows = [];
  for (const race of races) {
    const profile = trackProfile(race.track);
    const runners = race.runners.filter(r => r.finishTime > 0);
    if (runners.length < 2) continue;
    const X = runners.map(r => [...features(r, profile), r.formPenalty / 15]);
    const mx = X[0].map((_, j) => mean(X.map(x => x[j])));
    const my = mean(runners.map(r => r.finishTime));
    runners.forEach((r, i) => rows.push({ slug: r.slug, x: X[i].map((v, j) => v - mx[j]), y: r.finishTime - my }));
  }
  if (rows.length < 20) throw new Error('Pas assez de courses terminées pour apprendre');
  const k = rows[0].x.length;
  const A = Array.from({ length: k }, (_, i) => Array.from({ length: k }, (_, j) =>
    rows.reduce((t, r) => t + r.x[i] * r.x[j], i === j ? lambda : 0)));
  const b = Array.from({ length: k }, (_, i) => rows.reduce((t, r) => t + r.x[i] * r.y, 0));
  const w = solve(A, b);

  // Écart de chaque cheval à ce que ses stats annonçaient, ramené vers 0 quand il a peu couru.
  const resid = {};
  let sq = 0;
  for (const r of rows) {
    const e = r.y - dot(w, r.x);
    sq += e * e;
    (resid[r.slug] ??= []).push(e);
  }
  const habit = Object.fromEntries(Object.entries(resid).map(([s, e]) => [s, mean(e) * e.length / (e.length + 4)]));
  return { w, habit, sigma: Math.sqrt(sq / rows.length), samples: rows.length };
}

function rng(seed) { // mulberry32 : mêmes données, même pronostic
  return () => {
    let t = (seed += 0x6D2B79F5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function predict(model, track, horses, sims = 20000) {
  const profile = trackProfile(track);
  const formWeight = model.w.at(-1);
  const base = horses.map(h => dot(model.w.slice(0, -1), features(h, profile)) + (model.habit[h.slug] ?? 0));
  const random = rng(1);
  const gauss = () => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
  const win = horses.map(() => 0), top3 = horses.map(() => 0);
  for (let i = 0; i < sims; i++) {
    const order = base
      .map((t, j) => [t + formWeight * (1 + Math.floor(random() * 15)) / 15 + model.sigma * gauss(), j])
      .sort((a, b) => a[0] - b[0]);
    win[order[0][1]]++;
    for (const [, j] of order.slice(0, 3)) top3[j]++;
  }
  return horses.map((h, i) => ({ ...h, win: win[i] / sims, top3: top3[i] / sims })).sort((a, b) => b.win - a.win);
}

export function record(races, slug) {
  const runs = races.flatMap(r => r.runners.filter(x => x.slug === slug).map(x => ({ place: x.place, track: r.track.name })));
  return {
    races: runs.length,
    wins: runs.filter(r => r.place === 1).length,
    podiums: runs.filter(r => r.place <= 3).length,
    average: runs.length ? mean(runs.map(r => r.place)) : null,
    runs,
  };
}

async function get(path) {
  const res = await fetch(BASE + path, { credentials: 'omit', cache: 'no-store' });
  if (!res.ok) throw new Error(`${path} : erreur ${res.status}`);
  return res.text();
}

// Les pages lues pendant la session sont gardées : changer de course ne relance que ce qui manque.
const memo = new Map();
function cached(key, make) {
  if (!memo.has(key)) {
    const pending = make();
    memo.set(key, pending);
    pending.catch(() => memo.delete(key));
  }
  return memo.get(key);
}
export function forget() {
  memo.clear();
}
const page = path => cached(path, () => get(path));

// number null : la prochaine course. Sinon la course demandée, par son numéro.
// refresh vide le cache (bouton Actualiser).
export async function load({ number = null, refresh = false } = {}) {
  if (refresh) forget();
  const html = await page(number == null ? '/games/tierce' : `/games/tierce/races/${number}`);
  const { race, upcoming } = pageData(html, o => Array.isArray(o.upcoming) && o.race?.runners && o.race?.track);
  const history = await page('/games/tierce/history');
  const ids = [...new Set([...history.matchAll(/races\/(\d+)/g)].map(m => +m[1]))].sort((a, b) => b - a).slice(0, 60);
  const [races, horses] = await Promise.all([
    Promise.all(ids.map(async id => pageData(await page(`/games/tierce/races/${id}`), o => o.replay && o.runners))),
    Promise.all(race.runners.map(async r => ({ ...r, ...parseHorse(await page(`/games/tierce/horses/${encodeURIComponent(r.slug)}`)) }))),
  ]);
  const stylesheets = [...html.matchAll(/href="([^"]+\.css)"/g)].map(m => new URL(m[1], `${BASE}/games/tierce`))
    .filter(u => u.origin === BASE).map(u => u.href);
  return { race, upcoming, races: races.filter(r => r.finished), horses, stylesheets };
}
