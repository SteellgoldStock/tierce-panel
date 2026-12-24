// node test.mjs [chemin/chevaux-tierce.json]
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { load, train, predict, parseLiteral, parseHorse, BASE } from './tierce-extension/model.js';

assert.deepStrictEqual(parseLiteral('x={a:.5,b:new Date(12),c:"{d:.1}",e:[-.2,void 0]};', 2),
  { a: 0.5, b: 12, c: '{d:.1}', e: [-0.2, null] });
assert.throws(() => parseLiteral('{a:alert(1)}', 0));

const { race, upcoming, races, horses } = await load();
assert.ok(upcoming.length >= 1 && upcoming.every(r => Number.isInteger(r.number) && Number.isInteger(r.startsAt)));
console.log('à venir', upcoming.map(r => `n° ${r.number} ${r.name}`).join(' | '));
const model = train(races);
const ranking = predict(model, race.track, horses);
assert.ok(Math.abs(ranking.reduce((t, h) => t + h.win, 0) - 1) < 1e-6);
console.log(`Course ${race.number} ${race.track.name}, ${races.length} courses, ${model.samples} temps, erreur ${model.sigma.toFixed(1)} s`);
console.log('poids', model.w.map(v => v.toFixed(1)).join(' '));
for (const h of ranking) console.log(h.number, h.name.padEnd(12), (h.win * 100).toFixed(1).padStart(5) + ' %', (h.top3 * 100).toFixed(0).padStart(3) + ' % podium');

// Une autre course à venir se charge et se pronostique avec le même modèle (cache de la session).
const other = upcoming.find(r => r.number !== race.number);
if (other) {
  const next = await load({ number: other.number });
  assert.strictEqual(next.race.number, other.number);
  assert.ok(next.horses.every(h => h.stats && Number.isInteger(h.heightCM)));
  const nextRanking = predict(model, next.race.track, next.horses);
  assert.ok(Math.abs(nextRanking.reduce((t, h) => t + h.win, 0) - 1) < 1e-6);
  console.log(`Course ${other.number} ${next.race.track.name} : favori ${nextRanking[0].name} à ${(nextRanking[0].win * 100).toFixed(1)} %`);
}

// Validation : chaque course est pronostiquée par un modèle qui ne l'a pas vue.
const camille = process.argv[2] ? JSON.parse(readFileSync(process.argv[2], 'utf8')) : null;
const KEYS = { vitesse: 'speed', depart: 'start', endurance: 'stamina', detente: 'jumping', foulee: 'stride', agilite: 'agility', puissance: 'power', mental: 'mental' };
const total = (r, weights = {}) => Object.entries(KEYS).reduce((t, [fr, en]) => t + r.stats[en] * (weights[fr] ?? 1), 0);
const methods = {
  'ce modèle': (race, others) => predict(train(others), race.track, race.runners.map(({ formPenalty, ...r }) => r), 5000).map(r => r.slug),
  'cote la plus basse': race => [...race.runners].sort((a, b) => a.winOdds - b.winOdds).map(r => r.slug),
  'total des stats': race => [...race.runners].sort((a, b) => total(b) - total(a)).map(r => r.slug),
  'pondération Camille': race => [...race.runners].sort((a, b) => total(b, camille?.ponderation) - total(a, camille?.ponderation)).map(r => r.slug),
};
for (const [name, rank] of Object.entries(methods)) {
  let first = 0, podium = 0;
  for (const r of races) {
    const winner = r.runners.find(x => x.place === 1).slug;
    const order = rank(r, races.filter(o => o !== r));
    first += order[0] === winner;
    podium += order.slice(0, 3).includes(winner);
  }
  console.log(`${name.padEnd(20)} vainqueur ${first}/${races.length}, dans le top 3 ${podium}/${races.length}`);
}

if (camille) {
  let wrong = 0;
  for (const c of camille.chevaux) {
    const live = parseHorse(await (await fetch(`${BASE}/games/tierce/horses/${c.slug}`)).text());
    const diff = Object.entries(KEYS).filter(([fr, en]) => c.stats[fr] !== live.stats[en]);
    if (diff.length || c.taille_cm !== live.heightCM || c.poids_kg !== live.weightKG) { wrong++; console.log('diffère', c.slug, diff.map(d => d[0]).join(',')); }
  }
  console.log(`JSON de Camille : ${camille.chevaux.length - wrong}/${camille.chevaux.length} chevaux identiques au site (stats, taille, poids)`);
}
