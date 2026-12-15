import { SUPABASE_URL, SUPABASE_ANON_KEY, INKS, PAPER, BASEMAP_STYLE } from './config.js';

const PVD = [[-71.475, 41.785], [-71.365, 41.865]];   // [[west,south],[east,north]]
const RI  = [[-71.91, 41.36], [-71.12, 42.02]];
const $ = s => document.querySelector(s);

// ======================================================================
// 1. Basemap: OpenFreeMap vector tiles, recolored into riso inks.
//    Every layer gets metadata.ink (which riso drum it would print on).
// ======================================================================
// A solid color that looks like `tone` (0–1) of ink printed on the paper. Using solid colors
// instead of opacity stops overlapping line segments from stacking into dark blobs.
const mix = (ink, tone, base = PAPER) => '#' + [1, 3, 5].map(i => {
  const a = parseInt(base.slice(i, i + 2), 16), b = parseInt(ink.slice(i, i + 2), 16);
  return Math.round(a + (b - a) * tone).toString(16).padStart(2, '0');
}).join('');
// Final-map inks: base map (streets, water, parks) screened in pink, bike network solid black.
const BASE = INKS.pink, BIKE = INKS.black;
const solidLine = (l, p, ink, tone) => { p['line-color'] = mix(ink, tone); delete p['line-opacity']; l.metadata.tone = tone; };

// Old-style (pre-expression) filters can't be mixed with expressions, so convert them first.
function legacyToExpr(f) {
  if (!Array.isArray(f) || typeof f[0] !== 'string') return f;
  const [op, ...a] = f;
  const get = k => k === '$type' ? ['geometry-type'] : k === '$id' ? ['id'] : ['get', k];
  const isExpr = ['get', 'has', 'match', 'case', 'coalesce', 'to-string', 'literal', 'zoom', 'geometry-type'];
  if (op === 'all' || op === 'any') return [op, ...a.map(legacyToExpr)];
  if (op === 'none') return ['!', ['any', ...a.map(legacyToExpr)]];
  if (['==', '!=', '<', '<=', '>', '>='].includes(op) && typeof a[0] === 'string' && a.length === 2) {
    if (op === '==' || op === '!=') return [op, get(a[0]), a[1]];
    return [op, get(a[0]), a[1]];
  }
  if (op === 'in' && typeof a[0] === 'string' && !(Array.isArray(a[1]) && isExpr.includes(a[1][0]))) return ['match', get(a[0]), a.slice(1), true, false];
  if (op === '!in' && typeof a[0] === 'string') return ['match', get(a[0]), a.slice(1), false, true];
  if (op === 'has' && a.length === 1 && typeof a[0] === 'string') return ['has', a[0]];
  if (op === '!has') return ['!', ['has', a[0]]];
  return f;                                  // already an expression
}

function risoStyle(style, riGeom) {
  const has = (layer, word) => JSON.stringify([layer.id, layer.filter]).includes(word);
  for (const l of style.layers) {
    const sl = l['source-layer'] || '';
    const p = (l.paint ||= {});
    l.metadata = { ...(l.metadata || {}), ink: 'black' };

    if (l.type === 'background') { p['background-color'] = PAPER; l.metadata.ink = 'none'; continue; }
    if (l.type === 'fill-extrusion') { l.layout = { ...(l.layout || {}), visibility: 'none' }; continue; }

    if (l.type === 'fill') {
      delete p['fill-pattern']; delete p['fill-outline-color']; delete p['fill-opacity'];
      // water + wetlands: grays (black ink at low opacity → screened gray on the riso)
      if (sl === 'water') { p['fill-color'] = mix(BASE, 0.2); l.metadata.tone = 0.2; }
      else if (sl === 'landcover' && /wetland/.test(JSON.stringify(l.filter))) { p['fill-color'] = mix(BASE, 0.08); l.metadata.tone = 0.08; }
      else if (sl === 'park' || (sl === 'landcover' && /wood|grass|park|forest|scrub/.test(JSON.stringify(l.filter)))) {
        p['fill-color'] = mix(BASE, 0.1); l.metadata.tone = 0.1;
      }
      else if (sl === 'building') { p['fill-color'] = mix(BASE, 0.09); l.metadata.tone = 0.09; }
      else { l.layout = { ...(l.layout || {}), visibility: 'none' }; }       // landuse, sand, ice… off
      continue;
    }

    if (l.type === 'line') {
      delete p['line-gradient']; delete p['line-pattern'];
      if (sl === 'waterway') { solidLine(l, p, BASE, 0.35); }
      else if (sl === 'boundary') { solidLine(l, p, BASE, 0.25); p['line-dasharray'] = [3, 2]; }
      else if (sl === 'transportation' || sl === 'transportation_name') {
        if (has(l, 'motorway') || has(l, 'trunk')) {
          if (/casing/.test(l.id)) { l.layout = { ...(l.layout || {}), visibility: 'none' }; continue; }
          solidLine(l, p, BASE, 0.6);
        } else if (/casing/.test(l.id)) {
          l.layout = { ...(l.layout || {}), visibility: 'none' };      // flat, printed look: no casings
        } else if (has(l, 'rail')) {
          solidLine(l, p, BASE, 0.35);
        } else if (has(l, 'path') || has(l, 'track')) {
          l.layout = { ...(l.layout || {}), visibility: 'none' };      // our own bike layer replaces paths
        } else {
          solidLine(l, p, BASE, 0.6);
        }
      } else { l.layout = { ...(l.layout || {}), visibility: 'none' }; }
      continue;
    }

    if (l.type === 'symbol') {
      if (l.layout?.['icon-image'] && !l.layout?.['text-field']) { l.layout.visibility = 'none'; continue; }
      if (sl === 'poi' || /shield/.test(l.id)) { l.layout = { ...(l.layout || {}), visibility: 'none' }; continue; }
      p['text-color'] = sl === 'water_name' ? '#5a5a5a' : INKS.black;
      p['text-halo-color'] = PAPER; p['text-halo-width'] = 1.4;
      delete p['icon-color'];
      // only label places inside Rhode Island
      const inRI = ['within', riGeom];
      l.filter = l.filter ? ['all', legacyToExpr(l.filter), inRI] : inRI;
    }
  }

  // Outside Rhode Island, only the top level of detail: major roads, faded. Minor streets
  // keep to RI. (`within` works on lines and points, which is what roads and labels are.)
  const inRI = ['within', riGeom], outRI = ['!', inRI];
  const withFilter = (l, f) => ({ ...l, filter: l.filter ? ['all', legacyToExpr(l.filter), f] : f });
  const layers = [];
  for (const l of style.layers) {
    if (l.type !== 'line' || l['source-layer'] !== 'transportation' || l.layout?.visibility === 'none') { layers.push(l); continue; }
    layers.push(withFilter(l, inRI));
    if (has(l, 'motorway') || has(l, 'trunk') || has(l, 'primary')) {
      const o = withFilter(l, outRI);
      o.id = l.id + '-outside';
      o.paint = { ...l.paint, 'line-color': mix(BASE, 0.28) };
      o.metadata = { ...l.metadata, tone: 0.28 };
      layers.push(o);
    }
  }
  // Buildings go under the water, so the outside-RI veil (inserted just before the water)
  // can cover buildings, parks and land outside RI while the sea is drawn on top, unchanged.
  const isWater = l => l['source-layer'] === 'water' && l.type === 'fill';
  const firstWater = layers.findIndex(isWater);
  const buildings = layers.filter(l => l['source-layer'] === 'building');
  style.layers = layers.filter(l => l['source-layer'] !== 'building');
  style.layers.splice(style.layers.findIndex(isWater), 0, ...buildings);
  return style;
}

// Fetch the basemap style and our own data at the same time.
const getJSON = u => fetch(u).then(r => r.json());
const [rawStyle, bikeRaw, maskRaw, riRaw] = await Promise.all([getJSON(BASEMAP_STYLE), getJSON('data/bike.geojson'), getJSON('data/mask.geojson'), getJSON('data/ri.geojson')]);
const style = risoStyle(rawStyle, riRaw);
const map = new maplibregl.Map({
  container: 'map', style, bounds: PVD, maxBounds: [[-72.4, 41.1], [-70.6, 42.3]],
  attributionControl: false   // credits live in the footer instead (OpenFreeMap, OpenMapTiles, OSM)
});
// zoom +/− lives in the bottom-left dock beside "Jump to", not in a map corner
const navCtl = new maplibregl.NavigationControl({ showCompass: false });
document.getElementById('navDock').prepend(navCtl.onAdd(map));
map.addControl(new maplibregl.ScaleControl({ unit: 'imperial' }), 'bottom-right');
// 'style.load' fires as soon as the style is parsed — no waiting for every tile like 'load'.
await new Promise(r => map.once('style.load', r));

// First label layer: our overlays go underneath it so street names stay readable.
const firstLabel = map.getStyle().layers.find(l => l.type === 'symbol')?.id;

// ======================================================================
// 2. Overlays: grey-out outside Rhode Island, bike network
// ======================================================================

// Outside RI: a flat paper-grey veil over the land (and the buildings and parks on it). It is
// inserted just below the water, so the sea is drawn on top and looks the same everywhere, and
// below the roads, which risoStyle() has already cut down to faded major roads outside RI.
const firstWaterId = map.getStyle().layers.find(l => l['source-layer'] === 'water' && l.type === 'fill')?.id;
map.addSource('mask', { type: 'geojson', data: maskRaw });
map.addLayer({ id: 'outside-ri', type: 'fill', source: 'mask', metadata: { ink: 'black', tone: 0.06 },
  paint: { 'fill-color': mix(BASE, 0.06), 'fill-antialias': false } }, firstWaterId);
map.addLayer({ id: 'ri-edge', type: 'line', source: 'mask', metadata: { ink: 'black' },
  paint: { 'line-color': mix(BASE, 0.3), 'line-width': 0.8 } }, firstWaterId);

// Paper texture, very faint, multiplied over the map (under the pins and notes).
// It is pinned to the map, not the screen: the folds stay at the same place on the ground and
// move and scale with the map when you pan or zoom, like a printed sheet.
const paper = document.createElement('div');
paper.className = 'paper';
map.getCanvas().after(paper);
const PAPER_ANCHOR = [-71.475, 41.865];          // top-left corner of one sheet
const PAPER_Z0 = 12, PAPER_W = 1000, PAPER_H = 563; // one sheet's size in px at zoom 12 (about 2×2 sheets over Providence)
function placePaper() {
  const k = 2 ** (map.getZoom() - PAPER_Z0), p = map.project(PAPER_ANCHOR);
  paper.style.backgroundSize = `${PAPER_W * k}px ${PAPER_H * k}px`;
  paper.style.backgroundPosition = `${p.x}px ${p.y}px`;
}
map.on('move', placePaper);
placePaper();

// Riso-style grain over the map, very light. Pinned to the map exactly like the paper: it pans
// and zooms with the map, so it never slides relative to the streets.
const grain = document.createElement('div');
grain.className = 'grain';
paper.after(grain);
// Light speckle (screen-blended) so the texture also shows on the ink: lines get the paper
// showing through them like riso dropout, which a darkening multiply can't do on dark/pink ink.
const grainLight = document.createElement('div');
grainLight.className = 'grain-light';
grain.after(grainLight);
const GRAIN_W = 1800, GRAIN_H = 1200;   // one grain tile's size in px at zoom 12
function placeGrain() {
  const k = 2 ** (map.getZoom() - PAPER_Z0), p = map.project(PAPER_ANCHOR);
  for (const el of [grain, grainLight]) {
    el.style.backgroundSize = `${GRAIN_W * k}px ${GRAIN_H * k}px`;
    el.style.backgroundPosition = `${p.x}px ${p.y}px`;
  }
}
map.on('move', placeGrain);
placeGrain();

let bike = bikeRaw;
map.addSource('bike', { type: 'geojson', data: bike });
const W = (a, b) => ['interpolate', ['linear'], ['zoom'], 10, a, 16, b];
const BIKE_LAYERS = [
  { id: 'bike-path',   kinds: ['path', 'track'], paint: { 'line-width': W(1.6, 5) } },
  { id: 'bike-lane',   kinds: ['lane'],          paint: { 'line-width': W(1.2, 4), 'line-dasharray': [0.6, 1.4] } }
];
for (const b of BIKE_LAYERS) {
  map.addLayer({ id: b.id, type: 'line', source: 'bike', metadata: { ink: 'bike' },
    filter: ['in', ['get', 'kind'], ['literal', b.kinds]],
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': BIKE, ...b.paint } }, firstLabel);   // b.paint can override the color
}
map.on('click', 'bike-path', e => !placing && showBikeName(e));
map.on('click', 'bike-lane', e => !placing && showBikeName(e));
for (const b of BIKE_LAYERS) {
  map.on('mouseenter', b.id, () => { if (!placing) map.getCanvas().style.cursor = 'pointer'; });
  map.on('mouseleave', b.id, () => { if (!placing) map.getCanvas().style.cursor = ''; });
}
function showBikeName(e) {
  const p = e.features[0].properties;
  const label = { path: 'Path', track: 'Protected lane', lane: 'Painted lane', shared: 'Sharrow' }[p.kind] || 'Bike route';
  new maplibregl.Popup({ closeButton: false, className: 'bikepop' }).setLngLat(e.lngLat)
    .setText(p.name ? `${p.name} · ${label}` : label).addTo(map);
}


const BBOX = '41.74,-71.52,41.92,-71.30';
const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
function classifyOSM(t) {
  if (t.highway === 'cycleway' || (t.bicycle === 'designated' && /^(path|footway)$/.test(t.highway))) return 'path';
  const v = [t.cycleway, t['cycleway:both'], t['cycleway:left'], t['cycleway:right']].join(' ');
  if (/track|separate/.test(v)) return 'track';
  if (/lane/.test(v)) return 'lane';
  return 'shared';
}
async function refreshBike() {
  setStatus('Fetching the bike network (one time)…');
  const q = `[out:json][timeout:90];(
    way["highway"="cycleway"](${BBOX});
    way["highway"~"^(path|footway)$"]["bicycle"="designated"](${BBOX});
    way["cycleway"~"^(lane|track|shared_lane|opposite_lane|opposite_track)$"](${BBOX});
    way["cycleway:both"~"^(lane|track|shared_lane)$"](${BBOX});
    way["cycleway:left"~"^(lane|track|shared_lane)$"](${BBOX});
    way["cycleway:right"~"^(lane|track|shared_lane)$"](${BBOX}););out geom;`;
  let osm = null;
  for (const url of OVERPASS) {
    try {
      const r = await fetch(url, { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
      if (!r.ok) continue;
      osm = (await r.json()).elements.filter(e => e.type === 'way' && e.geometry?.length > 1).map(e => ({
        type: 'Feature', properties: { kind: classifyOSM(e.tags || {}), name: e.tags?.name || '', osm: true },
        geometry: { type: 'LineString', coordinates: e.geometry.map(p => [+p.lon.toFixed(5), +p.lat.toFixed(5)]) }
      }));
      break;
    } catch (err) { console.warn('Overpass failed', url, err); }
  }
  if (!osm) { setStatus('Couldn’t reach OpenStreetMap. Showing the bundled paths.', 5000); return; }
  const inside = f => f.geometry.coordinates.every(([x, y]) => y > 41.74 && y < 41.92 && x > -71.52 && x < -71.30);
  bike = { type: 'FeatureCollection', features: [...osm, ...bike.features.filter(f => !inside(f))] };
  map.getSource('bike').setData(bike);
  try {
    const r = await fetch('/api/save-bike', { method: 'POST', body: JSON.stringify(bike) });
    setStatus(r.ok ? `Saved ${osm.length} segments to data/bike.geojson. Next load is instant.` : `Loaded ${osm.length} segments.`, 4000);
  } catch { setStatus(`Loaded ${osm.length} segments.`, 3000); }
}
function setStatus(msg, hideAfter) {
  const el = $('#status'); el.textContent = msg; el.hidden = false;
  clearTimeout(setStatus.t); if (hideAfter) setStatus.t = setTimeout(() => (el.hidden = true), hideAfter);
}

// Bundled file already has OpenStreetMap detail → instant. Otherwise fetch once, then
// save it into data/bike.geojson through serve.py so every later load is instant.

if (!bike.features.some(f => f.properties.osm)) refreshBike();

$('#zpvd').onclick = () => map.fitBounds(PVD, { padding: 20 });
$('#zri').onclick = () => map.fitBounds(RI, { padding: 20 });

// ======================================================================
// 3. Sticky notes: Supabase if configured, else this browser only
// ======================================================================
const store = await makeStore();
async function makeStore() {
  if (SUPABASE_URL && SUPABASE_ANON_KEY) {
    const { createClient } = await import('https://esm.sh/@supabase/supabase-js@2.45.4');
    const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
    return {
      shared: true,
      async all() { const { data, error } = await sb.from('notes').select('*').order('created_at'); if (error) console.error(error); return data || []; },
      async add(n) { const { data, error } = await sb.from('notes').insert(n).select().single(); if (error) throw error; return data; },
      async remove() { throw new Error('Delete shared notes from the Supabase table editor.'); },
      live(cb) { sb.channel('notes').on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notes' }, ({ new: n }) => cb(n)).subscribe(); }
    };
  }
  const KEY = 'ride-around-it-notes';
  const read = () => { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; } };
  const write = a => { try { localStorage.setItem(KEY, JSON.stringify(a)); } catch {} };
  return {
    shared: false,
    async all() { return read(); },
    async add(n) { const row = { ...n, id: crypto.randomUUID(), created_at: new Date().toISOString() }; write([...read(), row]); return row; },
    async remove(id) { write(read().filter(n => n.id !== id)); },
    live() {}
  };
}

let notes = [];
const markers = new Map();
const tilt = id => { let h = 0; for (const c of String(id)) h = (h * 31 + c.charCodeAt(0)) | 0; return ((h % 70) / 10).toFixed(1) + 'deg'; };

// Each note is a pushpin. Tap it and its sticky note opens above it.
// Field-guide species (Zine 3). Older notes may carry the earlier tags, kept so they still read.
const TAGS = { ramp: 'Ramp Street', shadow: 'Highway Shadow', vanishing: 'Vanishing Bike Lane', slip: 'Slip Lane',
  beg: 'Beg Button', good: 'Good species', other: 'Sighting',
  hostile: 'Hostile to bikes', memory: 'Memory', wish: 'I wish…' };
function closeNotes(except) {
  for (const m of markers.values()) {
    const el = m.getElement();
    if (el !== except) { el.classList.remove('open'); el.setAttribute('aria-expanded', 'false'); el.style.zIndex = ''; }
  }
}
function addMarker(n, fresh = false) {
  const el = document.createElement('div');
  el.className = 'pin';
  el.tabIndex = 0;
  el.setAttribute('role', 'button');
  el.setAttribute('aria-label', 'Note: ' + n.body);
  el.setAttribute('aria-expanded', 'false');
  el.innerHTML = '<img class="pin-img" src="assets/pin.png" alt="" draggable="false"><div class="sticky"><p class="txt"></p><p class="meta"></p></div>';
  el.querySelector('.sticky').style.setProperty('--r', tilt(n.id));
  el.querySelector('.txt').textContent = n.body;                                   // never innerHTML for user text
  el.querySelector('.meta').textContent = [n.author && '— ' + n.author, TAGS[n.tag]].filter(Boolean).join(' · ');
  el.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); el.click(); } });
  el.addEventListener('click', e => {
    e.stopPropagation();
    if (e.target.closest('.sticky')) return;            // clicking the note itself keeps it open
    const open = !el.classList.contains('open');
    closeNotes(el);
    el.classList.toggle('open', open);
    el.setAttribute('aria-expanded', open);
    el.style.zIndex = open ? 10 : '';
  });
  // offset nudges the needle tip (not the image center) onto the exact spot
  const m = new maplibregl.Marker({ element: el, anchor: 'bottom', offset: [1.6, 0] }).setLngLat([n.lon, n.lat]).addTo(map);
  markers.set(n.id, m);
  if (fresh) { el.classList.add('drop'); el.click(); }
}
map.on('click', () => { if (!placing) closeNotes(); });
addEventListener('keydown', e => { if (e.key === 'Escape') closeNotes(); });

// ---- add a note ----
let placing = false, pending = null;
function setPlacing(on) {
  placing = on;
  $('#addBtn').setAttribute('aria-pressed', on);
  $('#map').classList.toggle('placing', on);
  $('#hint').hidden = !on;
}
$('#addBtn').onclick = () => setPlacing(!placing);
addEventListener('keydown', e => { if (e.key === 'Escape') setPlacing(false); });

map.on('click', e => {
  if (!placing) return;
  pending = { lon: +e.lngLat.lng.toFixed(6), lat: +e.lngLat.lat.toFixed(6) };
  setPlacing(false);
  $('#draftForm').reset();
  $('#draft').showModal();
});
$('#draft').addEventListener('close', async e => {
  console.log('Note window closed with', JSON.stringify(e.target.returnValue), pending ? 'at ' + pending.lon + ',' + pending.lat : '(no spot picked)');
  if (e.target.returnValue !== 'save' || !pending) return;
  const body = $('#body').value.trim(); if (!body) return;
  const row = { ...pending, body, tag: $('#draftForm').elements.tag.value || 'other', author: $('#author').value.trim() || null };
  pending = null;
  setStatus('Saving your note…');
  console.log('Saving note', row, store.shared ? '(Supabase)' : '(this browser)');
  try {
    const timeout = new Promise((_, no) => setTimeout(() => no(new Error('no answer from the notes server after 10 s')), 10000));
    const saved = await Promise.race([store.add(row), timeout]);
    if (!saved?.id) throw new Error('the server saved nothing back');
    if (!markers.has(saved.id)) { notes.push(saved); addMarker(saved, true); }
    setStatus('Pinned.', 2000);
  } catch (err) { console.error('Note not saved:', err); setStatus('Could not save the note: ' + (err?.message || err), 8000); }
});

// ---- list view (accessible alternative to the map): the sightings log ----
$('#listBtn').onclick = () => {
  const ol = $('#listItems'); ol.replaceChildren();
  if (!notes.length) { const li = document.createElement('li'); li.className = 'empty'; li.textContent = 'No sightings yet. Be the first.'; ol.append(li); }
  for (const n of [...notes].reverse()) {
    const li = document.createElement('li');
    const sp = document.createElement('span'); sp.className = 'sp'; sp.textContent = TAGS[n.tag] || 'Sighting';
    const tx = document.createElement('span'); tx.className = 'tx'; tx.textContent = n.body;
    const by = document.createElement('span'); by.className = 'by';
    by.textContent = [n.author, n.created_at && new Date(n.created_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })].filter(Boolean).join(' · ');
    const acts = document.createElement('span'); acts.className = 'acts';
    const go = document.createElement('button'); go.type = 'button'; go.textContent = 'Show';
    go.onclick = () => { $('#list').close(); map.flyTo({ center: [n.lon, n.lat], zoom: 17 }); };
    acts.append(go);
    li.append(sp, tx, by, acts);
    ol.append(li);
  }
  $('#list').showModal();
};

// ---- about: shown once on a first visit, then from the About button ----
$('#aboutBtn').onclick = () => $('#about').showModal();
try { if (!localStorage.getItem('fg-about-seen')) { $('#about').showModal(); localStorage.setItem('fg-about-seen', '1'); } } catch {}

notes = await store.all();
notes.forEach(n => addMarker(n));
store.live(n => { if (!markers.has(n.id)) { notes.push(n); addMarker(n, true); } });

// ======================================================================
// 5. Print export (hidden): press P (Shift+P for landscape)
//    Renders the map OFF-SCREEN at print size, waits until every tile, label and line has
//    loaded, then downloads one grayscale PNG per riso drum plus a color preview:
//      plate-bike.png      bike network (black drum)
//      plate-streets.png   streets, highways, borders (pink drum)
//      plate-labels.png    place and street names
//      plate-fills.png     parks, buildings, the outside-RI grey (as gray tones)
//      plate-water.png     sea, bay, rivers and ponds, solid black (set its tint in InDesign)
//      preview-color.png   everything together, for checking
//    Framed on the current map center and zoom, but covering the whole sheet.
// ======================================================================
const PRINT = { inW: 11, inH: 17, dpi: 300, scale: 3 };   // 11×17" at 300 ppi → 3300×5100 px

const isWaterLayer = l => ['water', 'waterway'].includes(l['source-layer']);
const plateOf = l => {
  if (l.type === 'background') return 'background';
  if (l.metadata?.ink === 'bike') return 'bike';
  if (l.type === 'symbol') return 'labels';
  if (isWaterLayer(l)) return 'water';                 // sea, bay, rivers, ponds: their own plate
  if (l.type === 'fill') return 'fills';
  return 'streets';
};
const COLOR_PROPS = { fill: ['fill-color'], line: ['line-color'], symbol: ['text-color', 'text-halo-color'], background: ['background-color'] };
const idle = m => new Promise(r => m.once('idle', r));
const blobOf = m => new Promise(r => m.getCanvas().toBlob(r, 'image/png'));
function save(name, blob) {
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

async function exportPrint(landscape = false) {
  const inW = landscape ? PRINT.inH : PRINT.inW, inH = landscape ? PRINT.inW : PRINT.inH;
  const pxW = inW * PRINT.dpi, pxH = inH * PRINT.dpi;
  setStatus(`Rendering print plates ${pxW}×${pxH}px… this takes a moment`);

  // Off-screen container at print size ÷ scale; pixelRatio = scale gives full resolution while
  // keeping line widths and label sizes as they look on screen.
  const box = document.createElement('div');
  Object.assign(box.style, { position: 'fixed', left: '-100000px', top: '0', width: pxW / PRINT.scale + 'px', height: pxH / PRINT.scale + 'px' });
  document.body.append(box);
  const style = map.getStyle();                       // includes the restyle, mask and bike data
  const pm = new maplibregl.Map({
    container: box, style, center: map.getCenter(), zoom: map.getZoom(), bearing: map.getBearing(),
    pixelRatio: PRINT.scale, preserveDrawingBuffer: true, interactive: false,
    attributionControl: false, fadeDuration: 0,
    maxCanvasSize: [8192, 8192]                       // default caps the canvas at 4096px
  });
  await new Promise(r => setTimeout(r, 0));
  const got = pm.getCanvas();
  if (got.width < pxW - 2) setStatus(`Your graphics card capped the export at ${got.width}×${got.height}px. Still printable; scale it up in InDesign.`);
  const files = [];                                   // collected, then downloaded as ONE zip
  try {
    await new Promise(r => pm.once('load', r));
    await idle(pm);
    files.push(['preview-color.png', await blobOf(pm)]);

    const layers = pm.getStyle().layers;
    const original = layers.map(l => ({ id: l.id, vis: pm.getLayoutProperty(l.id, 'visibility') ?? 'visible',
      paint: Object.fromEntries((COLOR_PROPS[l.type] || []).map(p => [p, pm.getPaintProperty(l.id, p)])) }));

    for (const plate of ['bike', 'streets', 'labels', 'fills', 'water']) {
      for (const l of layers) {
        const o = original.find(x => x.id === l.id);
        const group = plateOf(l);
        if (group === 'background') { pm.setPaintProperty(l.id, 'background-color', '#ffffff'); continue; }
        if (group !== plate || o.vis === 'none') { pm.setLayoutProperty(l.id, 'visibility', 'none'); continue; }
        pm.setLayoutProperty(l.id, 'visibility', 'visible');
        // gray tones stay gray (the riso screens them); everything else prints solid
        const tone = plate === 'water' ? null : (l.metadata?.tone ?? (l.id === 'bike-shared' ? 0.6 : null));
        const ink = tone ? mix('#000000', tone, '#ffffff') : '#000000';
        for (const p of COLOR_PROPS[l.type] || []) pm.setPaintProperty(l.id, p, p === 'text-halo-color' ? '#ffffff' : ink);
        if (l.type === 'fill') pm.setPaintProperty(l.id, 'fill-opacity', 1);
      }
      await idle(pm);
      files.push([`plate-${plate}.png`, await blobOf(pm)]);
      setStatus(`Rendered plate-${plate}.png…`);
    }
    // Browsers block a page from downloading several files at once, so zip them into one.
    setStatus('Zipping plates…');
    const { default: JSZip } = await import('https://esm.sh/jszip@3.10.1');
    const zip = new JSZip();
    for (const [name, blob] of files) zip.file(name, blob);
    save(`map-plates-${inW}x${inH}.zip`, await zip.generateAsync({ type: 'blob' }));
    setStatus(`Downloaded map-plates-${inW}x${inH}.zip: 4 plates + preview at ${pxW}×${pxH}px (${inW}×${inH}" at ${PRINT.dpi} ppi).`, 6000);
  } catch (err) {
    console.error(err);
    setStatus('Print export failed. See the browser console.', 6000);
  } finally {
    pm.remove(); box.remove();
  }
}
addEventListener('keydown', e => {
  if (e.key.toLowerCase() !== 'p' || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.target.closest('input, textarea, select, [contenteditable]') || document.querySelector('dialog[open]')) return;
  exportPrint(e.shiftKey);
});
