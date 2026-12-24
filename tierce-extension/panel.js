import { BASE, load, train, predict, record } from './model.js';

const app = document.getElementById('app');
const OBSTACLES = {
  low_hurdle: ['Haie basse', 'low-hurdle'], high_hurdle: ['Haie haute', 'high-hurdle'],
  wide_hurdle: ['Haie large', 'wide-hurdle'], water: ['Rivière', 'water'],
  series: ['Série serrée', 'series'], mound: ['Butte', 'mound'],
};
const TERRAINS = { turf: ['Lisse', '#6B4423'], mud: ['Boue', '#4F331B'], sand: ['Sable', '#C9A36A'], ice: ['Glissant', '#A9CFEA'] };
const STATS = { speed: 'Vitesse', start: 'Départ', stamina: 'Endurance', jumping: 'Détente',
  stride: 'Foulée', agility: 'Agilité', power: 'Puissance', mental: 'Mental' };

// Tout passe par textContent : rien de ce que renvoie le site n'est interprété comme du HTML.
function el(tag, cls, ...children) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  node.append(...children.filter(c => c != null && c !== false));
  return node;
}

function img(path, cls) {
  const node = el('img', cls);
  const url = new URL(path, BASE);
  if (url.origin === BASE) node.src = url.href;
  node.alt = '';
  return node;
}

const frame = (...children) => el('div', 'bg-frame p-1 pixel-corners', el('div', 'pixel-corners flex flex-col gap-4 bg-card p-4', ...children));
const title = text => el('h2', 'font-pixel text-[44px] leading-11', text);
const num = (v, digits = 0) => v.toLocaleString('fr-FR', { maximumFractionDigits: digits, minimumFractionDigits: digits });
const pct = v => v > 0 && v < 0.01 ? '<1 %' : `${num(v * 100)} %`;
const when = ms => new Date(ms).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' });

function button(label, onClick) {
  const node = el('button', 'group block shrink-0 cursor-pointer bg-frame p-1 pixel-corners outline-none hover:bg-white focus-visible:bg-white',
    el('span', 'flex h-13 items-center justify-center bg-block px-4 font-pixel text-[28px] leading-7 whitespace-nowrap text-white pixel-corners', label));
  node.type = 'button';
  node.addEventListener('click', onClick);
  return node;
}

function bar(value) {
  const lit = Math.round(value / 5);
  return el('div', 'flex gap-1', ...Array.from({ length: 20 }, (_, i) => el('span', `h-3.5 flex-1 ${i < lit ? 'bg-lime' : 'bg-block'}`)));
}

function loadStyles(urls) {
  return Promise.all(urls.map(href => document.querySelector(`link[href="${href}"]`) || new Promise(done => {
    const link = el('link');
    link.rel = 'stylesheet';
    link.href = href;
    link.onload = link.onerror = done;
    document.head.append(link);
  })));
}

function header() {
  return el('div', 'flex flex-wrap items-end justify-between gap-4 pt-3',
    el('h1', 'font-pixel text-[80px] leading-16', 'Tiercé'), button('Actualiser', () => refresh({ clear: true })));
}

// Les courses à venir : un onglet par course, on choisit celle qu'on veut pronostiquer.
function raceTabs(upcoming, current) {
  return el('div', 'flex gap-2 overflow-x-auto pb-1', ...upcoming.map(r => {
    const active = r.number === current;
    const node = el('button',
      `shrink-0 cursor-pointer p-1 pixel-corners outline-none ${active ? 'bg-white' : 'bg-frame hover:bg-white focus-visible:bg-white'}`,
      el('span', `flex h-14 flex-col items-start justify-center px-4 text-left pixel-corners ${active ? 'bg-grass' : 'bg-card'}`,
        el('span', 'text-lg leading-5 text-caption whitespace-nowrap', `n° ${r.number}, ${when(r.startsAt)}`),
        el('span', 'font-pixel text-[28px] leading-7 whitespace-nowrap', r.name)));
    node.type = 'button';
    node.setAttribute('aria-current', active ? 'page' : 'false');
    node.addEventListener('click', () => { if (!active) pick(r.number); });
    return node;
  }));
}

function trackCard(race) {
  const { track } = race;
  const counts = {};
  for (const o of track.obstacles) counts[o.type] = (counts[o.type] ?? 0) + 1;
  const terrain = el('div', 'flex h-3.5', ...track.segments.map(s => {
    const part = el('span');
    part.style.cssText = `flex:${s.to - s.from};background:${TERRAINS[s.terrain]?.[1] ?? '#A9CFEA'}`;
    return part;
  }));
  const legend = el('div', 'flex flex-wrap gap-x-6 gap-y-1', ...track.segments.map(s => {
    const [name, color] = TERRAINS[s.terrain] ?? [s.terrain, '#A9CFEA'];
    const dot = el('span', 'size-4');
    dot.style.backgroundColor = color;
    return el('span', 'inline-flex items-center gap-2 text-lg text-caption', dot, `${name} ${num(s.to - s.from)} m`);
  }));
  return frame(
    el('div', 'flex flex-col gap-1',
      el('span', 'text-lg text-caption', `Course n° ${race.number}, ${when(race.startsAt)}`),
      el('h2', 'font-pixel text-[44px] leading-11', track.name),
      el('span', 'font-pixel text-[32px] leading-8', `${num(track.distance)} m`)),
    terrain, legend,
    el('ul', 'grid grid-cols-2 gap-2', ...Object.entries(counts).map(([type, count]) => {
      const [name, file] = OBSTACLES[type] ?? [type, type];
      return el('li', 'flex items-center gap-3 bg-block px-3 py-2',
        img(`/images/tierce/obstacles/${file}.svg`, 'h-10.5 w-13.5 shrink-0'),
        el('div', 'min-w-0', el('p', 'font-pixel text-[28px] leading-6.5', String(count)), el('p', 'truncate text-caption', name)));
    })));
}

function winnerCard(h, races) {
  return el('div', 'bg-frame p-1 pixel-corners', el('div', 'pixel-corners flex flex-col gap-2 bg-grass px-6 py-5',
    el('span', 'text-xl', 'Vainqueur pronostiqué'),
    el('div', 'flex items-center gap-3', img(h.portraitURL, 'h-15 w-24 shrink-0'),
      el('span', 'font-pixel text-[44px] leading-11', `${h.number}. ${h.name}`)),
    el('span', 'font-pixel text-[80px] leading-16 tabular-nums', pct(h.win)),
    el('span', 'text-lg', `de chances de gagner, ${pct(h.top3)} de finir dans les 3 premiers`)));
}

function runnerCard(h, rank, races) {
  const past = record(races, h.slug);
  const tile = (label, value) => el('div', 'flex flex-col bg-block px-3 py-2',
    el('span', 'text-caption', label), el('span', 'font-pixel text-2xl', value));
  const details = el('details', 'bg-card pixel-corners',
    el('summary', 'flex items-center gap-3 p-2',
      img(h.portraitURL, 'h-10 w-16 shrink-0'),
      el('div', 'min-w-0 flex-1',
        el('p', 'truncate font-pixel text-[28px] leading-7', `${h.number}. ${h.name}`),
        el('p', 'truncate text-caption', `${rank === 1 ? '1er' : `${rank}e`} au pronostic, ${past.wins} vict. sur ${past.races}`)),
      el('span', 'font-pixel text-[28px] tabular-nums', pct(h.win))),
    el('div', 'flex flex-col gap-3 p-4',
      el('div', 'grid grid-cols-2 gap-2',
        tile('Courses', String(past.races)), tile('Victoires', String(past.wins)),
        tile('Podiums', String(past.podiums)), tile('Place moyenne', past.average == null ? '–' : num(past.average, 1)),
        tile('A fait gagner', `${num(h.won)} ROY`), tile('A fait perdre', `${num(h.lost)} ROY`),
        tile('Dans les 3 premiers', pct(h.top3)), tile('Gabarit', `${h.heightCM} cm, ${h.weightKG} kg`)),
      past.runs.length > 0 && el('p', 'text-caption', past.runs.map(r => `${r.place === 1 ? '1er' : `${r.place}e`} (${r.track})`).join(', ')),
      ...Object.entries(STATS).map(([key, label]) => el('div', 'flex flex-col gap-1',
        el('p', 'flex justify-between font-pixel text-2xl leading-6', el('span', '', label), el('span', '', String(h.stats[key]))),
        bar(h.stats[key])))));
  return el('li', 'p-1 pixel-corners bg-frame', details);
}

let busy = false;
let selected = null;

async function pick(number) {
  selected = number;
  await refresh();
}

async function refresh({ clear = false } = {}) {
  if (busy) return;
  busy = true;
  app.replaceChildren(el('p', 'text-lg text-caption', 'Lecture de la course et des chevaux…'));
  try {
    let data;
    try {
      data = await load({ number: selected, refresh: clear });
    } catch (error) {
      if (selected == null) throw error;
      selected = null;
      data = await load({ refresh: clear });
    }
    // La course choisie n'est plus au programme (partie ou annulée) : retour à la prochaine.
    if (selected != null && !data.upcoming.some(r => r.number === selected)) {
      selected = null;
      data = await load({ refresh: clear });
    }
    const { race, upcoming, races, horses, stylesheets } = data;
    await loadStyles(stylesheets);
    const model = train(races);
    const ranking = predict(model, race.track, horses);
    app.replaceChildren(header(), raceTabs(upcoming, race.number), winnerCard(ranking[0], races), trackCard(race),
      el('section', 'flex flex-col gap-4', title('Partants'),
        el('ol', 'flex flex-col gap-2', ...ranking.map((h, i) => runnerCard(h, i + 1, races)))),
      el('p', 'text-lg text-caption',
        `Appris sur ${races.length} courses terminées (${model.samples} temps, erreur d'environ ${num(model.sigma, 1)} s). `
        + "La forme du jour (−1 à −15 %) n'est tirée qu'au départ : le favori peut perdre."));
  } catch (error) {
    app.replaceChildren(header(), frame(el('p', 'text-lg', `Impossible de calculer le pronostic. ${error.message}`)));
  } finally {
    busy = false;
  }
}

refresh();
