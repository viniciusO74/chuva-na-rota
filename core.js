/* Previdog's do Tempo — núcleo de cálculo (usado pela página e pelo alerta automático) */
(function (G) {
const TZ = 'America/Sao_Paulo', THR = 0.3, HEAVY = 2.5;
const ENS = [['ecmwf_ifs025', 'ECMWF ENS'], ['gfs_seamless', 'GFS ENS'], ['icon_seamless', 'ICON EPS']];
const DET = [['ecmwf_ifs025', 'ECMWF'], ['gfs_seamless', 'GFS'], ['icon_seamless', 'ICON'], ['jma_seamless', 'JMA'], ['meteofrance_seamless', 'Météo-France'], ['gem_seamless', 'GEM'], ['ukmo_seamless', 'UKMO']];
const IS_NODE = typeof process !== 'undefined' && !!(process.versions && process.versions.node);
const DIAS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

const pad = n => String(n).padStart(2, '0');
const ymd = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const hkey = d => ymd(d) + 'T' + pad(d.getHours()) + ':00';
const hm = d => pad(d.getHours()) + ':' + pad(d.getMinutes());
const hmSay = d => d.getMinutes() ? d.getHours() + ' e ' + d.getMinutes() : d.getHours() + ' horas';
const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

/* ---------- interpretação da frase ---------- */
const WD = ['domingo', 'segunda', 'terca', 'quarta', 'quinta', 'sexta', 'sabado'];
function parseTime(t) {
  const n = norm(t); let h = null, m = 0;
  if (/meio[- ]?dia/.test(n)) h = 12;
  else {
    const r = n.match(/(\d{1,2})\s*(?:h|:|horas?)\s*(\d{2})?/) || n.match(/(\d{1,2})\s+e\s+(meia)/) || n.match(/(?:as|pelas|das|dos)\s+(\d{1,2})(?!\d)/);
    if (r) { h = +r[1]; m = r[2] === 'meia' ? 30 : r[2] ? +r[2] : 0; }
    if (h != null && /\d{1,2}\s*(?:h|horas?)?\s*e\s+meia/.test(n)) m = 30;
  }
  if (h == null) return null;
  if (/(da|de) (tarde|noite)/.test(n) && h < 12) h += 12;
  if (h > 23 || m > 59) return null;
  return { h, m };
}
function parseDate(n, now) {
  const d = new Date(now); d.setHours(0, 0, 0, 0);
  if (/depois de amanha/.test(n)) { d.setDate(d.getDate() + 2); return { d, explicit: true }; }
  if (/amanha/.test(n)) { d.setDate(d.getDate() + 1); return { d, explicit: true }; }
  if (/\bhoje\b/.test(n)) return { d, explicit: true };
  const dm = n.match(/\bdia\s+(\d{1,2})\b/);
  if (dm) { const x = new Date(d); x.setDate(+dm[1]); if (x < d) x.setMonth(x.getMonth() + 1); return { d: x, explicit: true }; }
  for (let i = 0; i < 7; i++) if (new RegExp('\\b' + WD[i]).test(n)) { const x = new Date(d); x.setDate(x.getDate() + (i - x.getDay() + 7) % 7); return { d: x, explicit: true }; }
  return { d, explicit: false };
}
const TP = '(?:\\s+d[ae]\\s+(?:manh[aã]|tarde|noite))?';
const TIME_RE = new RegExp('(?:^|\\s)(?:(?:a partir d[ao]s?|l[aá] pelas|[àa]s|por volta d[ao]s?)\\s+)?(?:\\d{1,2}\\s*(?:h|:|horas?)\\s*(?:\\d{2})?(?:\\s*min\\w*)?(?:\\s*e\\s+meia)?|\\d{1,2}\\s+e\\s+meia|meio[- ]?dia)' + TP + '|(?:^|\\s)(?:[àa]s|l[aá] pelas|por volta d[ao]s?)\\s+\\d{1,2}(?:\\s+e\\s+meia)?' + TP + '(?!\\d)', 'giu');
const DATE_RE = /(?<!\p{L})(depois de amanh[aã]|amanh[aã]|hoje|dia\s+\d{1,2}(?:\s+de\s+\p{L}+)?|(?:n[oa]\s+)?(?:pr[oó]xim[oa]\s+)?(?:domingo|segunda|ter[cç]a|quarta|quinta|sexta|s[aá]bado)(?:-feira)?)(?!\p{L})/giu;
const cleanPlace = s => (s || '').replace(TIME_RE, ' ').replace(DATE_RE, ' ').replace(/\b(e|eu|vou|saio|sair|indo|vamos|quero|ir)\s*$/i, '').replace(/[.,;!?]+$/, '').replace(/\s+/g, ' ').trim();
function parse(text, now = new Date()) {
  const raw = text.trim();
  const parts = raw.split(/\b(?:e\s+)?(?:volto|voltando|retorno|volta|regresso)\b/i);
  const ida = parts[0], volta = parts.slice(1).join(' ');
  const { d: date, explicit } = parseDate(norm(raw), now);
  const t1 = (ida.match(TIME_RE) || []).map(parseTime).find(Boolean);
  const t2 = volta ? (volta.match(TIME_RE) || []).map(parseTime).find(Boolean) : null;
  let body = ida.replace(TIME_RE, ' ').replace(DATE_RE, ' '), via = null, dest = null, orig = null;
  const vm = body.match(/\bpassando\s+(?:por|pel[ao]s?)\s+(.+?)(?=\s+(?:para|pra|pro|at[eé])\s|$)/i);
  if (vm) { via = cleanPlace(vm[1]); body = body.replace(vm[0], ' '); }
  const dm = body.match(/(?:^|\s)(?:para|pra|pro|at[eé])\s+(?:[oa]\s+)?(.+)$/i);
  if (dm) { dest = cleanPlace(dm[1]); body = body.slice(0, dm.index); }
  const om = body.match(/(?:^|\s)(?:saindo\s+)?(?:de|do|da|desde)\s+(.+)$/i);
  if (om) orig = cleanPlace(om[1]);
  let dep = new Date(date), assumedTomorrow = false;
  if (t1) dep.setHours(t1.h, t1.m, 0, 0);
  else { const x = new Date(now); x.setSeconds(0, 0); x.setMinutes(Math.ceil(x.getMinutes() / 5) * 5); if (explicit) dep.setHours(x.getHours(), x.getMinutes()); else dep = x; }
  if (!explicit && t1 && dep < now - 3600e3) { dep.setDate(dep.getDate() + 1); assumedTomorrow = true; }
  let back = null;
  if (t2) { back = new Date(dep); back.setHours(t2.h, t2.m, 0, 0); if (back < dep) back.setDate(back.getDate() + 1); }
  return { orig, dest, via, vias: via ? [via] : [], dep, back, assumedTomorrow, hasVolta: !!volta.trim(), timeGiven: !!t1, dateGiven: explicit };
}

/* ---------- rotas favoritas ---------- */
function atTime(day, hhmm) { const [h, m] = String(hhmm || '08:00').split(':').map(Number); const d = new Date(day); d.setHours(h || 0, m || 0, 0, 0); return d; }
/* saída da favorita num dia (null se não roda nesse dia) */
function favDepOn(fav, day) {
  if (fav.data) { return ymd(day) === fav.data ? atTime(day, fav.saida) : null; }
  return (fav.dias || []).includes(day.getDay()) ? atTime(day, fav.saida) : null;
}
function nextDep(fav, now = new Date()) {
  for (let k = 0; k < 15; k++) { const d = new Date(now); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + k); const t = favDepOn(fav, d); if (t && t > now - 30 * 60e3) return t; }
  return null;
}
function favQuery(fav, dep) {
  let back = null;
  if (fav.volta) { back = atTime(dep, fav.volta); if (back < dep) back.setDate(back.getDate() + 1); }
  return { orig: fav.orig || { casa: true }, dest: fav.dest, vias: fav.vias || (fav.via ? [fav.via] : []), dep, back };
}
function favWhen(fav) {
  const quando = fav.data ? fav.data.split('-').reverse().slice(0, 2).join('/') : (fav.dias || []).length === 7 ? 'Todo dia' : (fav.dias || []).slice().sort().map(i => DIAS[i]).join(', ') || 'Sem dia';
  return quando + ' · ' + (fav.saida || '--:--') + (fav.volta ? ' / volta ' + fav.volta : '');
}

/* ---------- serviços ---------- */
async function j(url) {
  const opt = IS_NODE ? { headers: { 'User-Agent': 'previdogs-do-tempo/1.0 (GitHub Actions)' } } : {};
  for (let k = 0; ; k++) {
    try {
      const r = await fetch(url, opt);
      if (r.ok) return r.json();
      if (k >= 2 || (r.status < 500 && r.status !== 429)) throw new Error('HTTP ' + r.status + ' em ' + new URL(url).host);
    } catch (e) { if (k >= 2 || /^HTTP 4/.test(e.message)) throw e; }
    await new Promise(ok => setTimeout(ok, 800 * (k + 1)));
  }
}
async function geocode(q, cache) {
  const c = String(q).match(/^\s*(-?\d{1,2}[.,]\d+)\s*[,;\s]\s*(-?\d{1,3}[.,]\d+)\s*$/);
  if (c) return { lat: +c[1].replace(',', '.'), lon: +c[2].replace(',', '.'), name: q.trim() };
  const k = norm(q); if (cache && cache[k]) return cache[k];
  let r = null;
  try { const p = await photon(q, 1); if (p.length) r = { lat: p[0].lat, lon: p[0].lon, name: p[0].label.split(',').slice(0, 2).join(',') }; } catch (e) {}
  if (!r) {
    const a = await j('https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=br&accept-language=pt-BR&viewbox=-54.7,-22.4,-47.9,-26.8&q=' + encodeURIComponent(q));
    if (!a.length) throw new Error('Não encontrei “' + q + '”. Use “Marcar no mapa”.');
    r = { lat: +a[0].lat, lon: +a[0].lon, name: a[0].display_name.split(',').slice(0, 2).join(',') };
  }
  if (cache) cache[k] = r;
  return r;
}
const BIAS = '&lat=-25.46&lon=-49.53&bbox=-74,-34,-34,6';
function plabel(p) {
  const st = [p.street, p.housenumber].filter(Boolean).join(', ');
  const a = [p.name || st, p.name && st && p.name !== p.street ? st : '', p.district || p.locality, p.city || p.county, p.state].filter(Boolean);
  return a.filter((x, i) => a.indexOf(x) === i).join(', ');
}
async function photon(q, limit = 5) {
  const a = await j('https://photon.komoot.io/api/?limit=' + Math.max(limit * 2, 10) + BIAS + '&zoom=9&location_bias_scale=0.1&q=' + encodeURIComponent(q));
  const R = 6371, d = (la, lo) => { const t = Math.PI / 180, x = (lo + 49.53) * t * Math.cos(-25.46 * t), y = (la + 25.46) * t; return R * Math.hypot(x, y); };
  const out = (a.features || []).map((f, i) => { const la = f.geometry.coordinates[1], lo = f.geometry.coordinates[0], km = d(la, lo);
    return { lat: la, lon: lo, label: plabel(f.properties), rank: (km < 60 ? 0 : f.properties.state === 'Paraná' ? 1 : 2) * 1000 + i }; });
  const seen = new Set();
  return out.sort((x, y) => x.rank - y.rank).filter(r => !seen.has(r.label) && seen.add(r.label)).slice(0, limit).map(({ rank, ...r }) => r);
}
async function reverse(lat, lon) {
  try { const a = await j('https://photon.komoot.io/reverse?limit=1&lat=' + lat + '&lon=' + lon); if (a.features && a.features.length) return plabel(a.features[0].properties); } catch (e) {}
  return null;
}
const isObj = x => !!x && typeof x === 'object';
const labelOf = x => isObj(x) ? (x.casa ? 'casa' : x.label || '') : (x || '');
async function resolvePlace(q, o) {
  if (isObj(q)) {
    if (q.casa) q = 'casa';
    else if (q.lat != null && q.lon != null) return { lat: +q.lat, lon: +q.lon, name: (q.label || 'ponto').split(',')[0] };
    else q = q.label || '';
  }
  if (!q || /^(casa|minha casa|de casa)$/i.test(q)) {
    if (!q && o.useGps && o.gps) return o.gps();
    if (isObj(o.casa) && o.casa.lat != null) return { lat: +o.casa.lat, lon: +o.casa.lon, name: 'casa' };
    if (isObj(o.casa) && o.casa.label) o = { ...o, casa: o.casa.label };
    if (o.casa && !isObj(o.casa)) { const r = await geocode(o.casa, o.cache); return { ...r, name: 'casa' }; }
    if (!q && o.gps) return o.gps();
    throw new Error('Cadastre o endereço de casa em Ajustes.');
  }
  if (/^(aqui|daqui)$/i.test(q)) { if (o.gps) return o.gps(); throw new Error('Localização indisponível.'); }
  return geocode(q, o.cache);
}
async function route(pts) {
  const r = await j('https://router.project-osrm.org/route/v1/driving/' + pts.map(p => p.lon.toFixed(5) + ',' + p.lat.toFixed(5)).join(';') + '?overview=full&geometries=geojson&steps=true&annotations=distance,duration');
  if (r.code !== 'Ok' || !r.routes.length) throw new Error('Não achei rota entre esses pontos.');
  return r.routes[0];
}
const hav = (a, b) => { const R = 6371e3, t = Math.PI / 180, dl = (b[1] - a[1]) * t, dn = (b[0] - a[0]) * t, x = Math.sin(dl / 2) ** 2 + Math.cos(a[1] * t) * Math.cos(b[1] * t) * Math.sin(dn / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(x)); };
/* ---------- malha hexagonal ---------- */
const COS0 = Math.cos(-25.5 * Math.PI / 180), SQ3 = Math.sqrt(3);
const HEX_NICE = [2.5, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30];
/* aresta da célula (km): ~25-30 células por trecho, mínimo 2,5 km */
function hexSize(km) { const want = Math.max(2.5, km / 45); return HEX_NICE.find(v => v >= want) || Math.ceil(want); }
const toXY = (lat, lon) => [lon * 111.32 * COS0, lat * 110.57];
const toLL = (x, y) => [y / 110.57, x / (111.32 * COS0)];
function hexOf(x, y, s) {
  const X = (2 / 3 * x) / s, Z = (-1 / 3 * x + SQ3 / 3 * y) / s, Y = -X - Z;
  let rx = Math.round(X), ry = Math.round(Y), rz = Math.round(Z);
  const dx = Math.abs(rx - X), dy = Math.abs(ry - Y), dz = Math.abs(rz - Z);
  if (dx > dy && dx > dz) rx = -ry - rz; else if (dy > dz) ry = -rx - rz; else rz = -rx - ry;
  return [rx, rz];
}
const hexCenter = (q, r, s) => [s * 1.5 * q, s * SQ3 * (r + q / 2)];
const hexPoly = (q, r, s) => { const [cx, cy] = hexCenter(q, r, s); return [0, 1, 2, 3, 4, 5].map(k => toLL(cx + s * Math.cos(Math.PI / 3 * k), cy + s * Math.sin(Math.PI / 3 * k))); };
/* percorre a rota, divide nas células e calcula entrada/saída em cada uma, com pausas a cada 2 h de estrada */
function sample(rt, dep, s, pauseMin = 0) {
  const c = rt.geometry.coordinates, ad = [], at = [];
  rt.legs.forEach(l => { if (l.annotation) { ad.push(...l.annotation.distance); at.push(...l.annotation.duration); } });
  const useAnn = ad.length === c.length - 1, cd = [0], ct = [0];
  for (let i = 1; i < c.length; i++) { cd.push(cd[i - 1] + (useAnn ? ad[i - 1] : hav(c[i - 1], c[i]))); ct.push(ct[i - 1] + (useAnn ? at[i - 1] : 0)); }
  const tot = cd[cd.length - 1];
  if (!useAnn) for (let i = 0; i < c.length; i++) ct[i] = rt.duration * cd[i] / tot;
  const ride = ct[ct.length - 1], P2 = 7200, pauses = pauseMin > 0 ? Math.max(0, Math.ceil(ride / P2) - 1) : 0;
  const adj = t => new Date(+dep + (t + Math.min(Math.floor(t / P2), pauses) * pauseMin * 60) * 1000);
  const steps = []; let acc = 0;
  rt.legs.forEach(l => (l.steps || []).forEach(st => { steps.push({ a: acc, b: acc + st.distance, n: st.ref || st.name || '' }); acc += st.distance; }));
  const road = km => { const m = km * 1000; const x = steps.find(st => m >= st.a && m <= st.b && st.n) || steps.filter(st => st.n).sort((u, v) => Math.abs((u.a + u.b) / 2 - m) - Math.abs((v.a + v.b) / 2 - m))[0]; return x ? x.n : ''; };
  const visits = []; let cur = null;
  const push = (lon, lat, d, t) => {
    const [x, y] = toXY(lat, lon), [q, r] = hexOf(x, y, s), key = q + ':' + r;
    if (!cur || cur.key !== key) {
      if (cur) { cur.kmOut = d / 1000; cur.tOut = t; cur.line.push([lat, lon]); visits.push(cur); }
      const [cy, cx] = toLL(...hexCenter(q, r, s));
      cur = { key, q, r, lat: +cy.toFixed(4), lon: +cx.toFixed(4), kmIn: d / 1000, tIn: t, line: [] };
    }
    cur.line.push([lat, lon]); cur.kmOut = d / 1000; cur.tOut = t;
  };
  const stepM = s * 1000 / 4;
  for (let i = 0; i < c.length; i++) {
    if (i > 0) { const n = Math.ceil((cd[i] - cd[i - 1]) / stepM); for (let k = 1; k < n; k++) { const f = k / n; push(c[i - 1][0] + (c[i][0] - c[i - 1][0]) * f, c[i - 1][1] + (c[i][1] - c[i - 1][1]) * f, cd[i - 1] + (cd[i] - cd[i - 1]) * f, ct[i - 1] + (ct[i] - ct[i - 1]) * f); } }
    push(c[i][0], c[i][1], cd[i], ct[i]);
  }
  if (cur) visits.push(cur);
  visits.forEach(v => { v.tIn = adj(v.tIn); v.tOut = adj(v.tOut); v.t = new Date((+v.tIn + +v.tOut) / 2); v.km = (v.kmIn + v.kmOut) / 2; v.road = road(v.km); v.poly = hexPoly(v.q, v.r, s); });
  return { pts: visits, km: tot / 1000, dur: (+adj(ride) - +dep) / 1000, ride, pauses, hex: s, line: c.map(x => [x[1], x[0]]) };
}

/* ---------- previsão ---------- */
const omURL = (base, pts, params, d1, d2) => base + '?latitude=' + pts.map(p => p.lat).join(',') + '&longitude=' + pts.map(p => p.lon).join(',') + '&timezone=' + encodeURIComponent(TZ) + '&start_date=' + d1 + '&end_date=' + d2 + '&' + params;
const arr = x => Array.isArray(x) ? x : [x];
function val(s, i) { if (!s || i < 0 || i >= s.length) return null; if (s[i] != null) return s[i]; for (const k of [1, -1, 2, -2]) { const v = s[i + k]; if (v != null) return v / 3; } return null; }
function win(s, idx, p) {
  const up = d => { const k = new Date(d); if (k.getMinutes() || k.getSeconds() || k.getMilliseconds()) k.setHours(k.getHours() + 1, 0, 0, 0); return k; };
  let mx = null; const end = up(p.tOut);
  for (let k = up(p.tIn); k <= end; k = new Date(+k + 3600e3)) { const i = idx[hkey(k)]; if (i == null) continue; const v = val(s, i); if (v != null) mx = Math.max(mx ?? 0, v); }
  return mx;
}
async function weather(all, tMin, tMax) {
  const d1 = ymd(new Date(tMin)), d2 = ymd(new Date(+tMax + 7200e3));
  const ens = ENS.map(([m]) => j(omURL('https://ensemble-api.open-meteo.com/v1/ensemble', all, 'hourly=precipitation&models=' + m, d1, d2)));
  const det = DET.map(([m]) => j(omURL('https://api.open-meteo.com/v1/forecast', all, 'hourly=precipitation&models=' + m, d1, d2)));
  const bm = j(omURL('https://api.open-meteo.com/v1/forecast', all, 'hourly=temperature_2m,wind_gusts_10m,precipitation_probability', d1, d2));
  const [E, D, B] = await Promise.all([Promise.allSettled(ens), Promise.allSettled(det), bm.then(arr).catch(() => null)]);
  const pack = (L, list) => L.map((r, i) => ({ name: list[i][1], ok: r.status === 'fulfilled', data: r.status === 'fulfilled' ? arr(r.value) : null }));
  return { E: pack(E, ENS), D: pack(D, DET), B };
}
function analyse(leg, W) {
  const P = leg.pts, loc = i => P[i].li;
  const idxOf = d => { const m = {}; d.hourly.time.forEach((t, i) => m[t] = i); return m; };
  const avg = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
  const ensOut = [], pointEns = P.map(() => []);
  W.E.filter(e => e.ok).forEach(e => {
    const keys = Object.keys(e.data[loc(0)].hourly).filter(k => k.startsWith('precipitation'));
    const idxs = P.map((_, i) => idxOf(e.data[loc(i)]));
    let wet = 0, valid = 0; const pw = P.map(() => [0, 0]);
    keys.forEach(k => { let any = false, has = false; P.forEach((p, i) => { const v = win(e.data[loc(i)].hourly[k], idxs[i], p); if (v != null) { has = true; pw[i][1]++; if (v >= THR) { any = true; pw[i][0]++; } } }); if (has) { valid++; if (any) wet++; } });
    if (valid) { ensOut.push({ name: e.name, p: wet / valid, n: valid }); pw.forEach((x, i) => { if (x[1]) pointEns[i].push(x[0] / x[1]); }); }
  });
  const detOut = [], pointDet = P.map(() => []);
  W.D.filter(e => e.ok).forEach(e => {
    let mx = null, at = null;
    P.forEach((p, i) => { const d = e.data[loc(i)]; const v = win(d.hourly.precipitation, idxOf(d), p); if (v != null) { pointDet[i].push(v >= THR ? 1 : 0); if (mx == null || v > mx) { mx = v; at = p; } } });
    if (mx != null) detOut.push({ name: e.name, mm: mx, at });
  });
  const ensP = avg(ensOut.map(x => x.p)), detF = detOut.length ? detOut.filter(x => x.mm >= THR).length / detOut.length : null;
  if (ensP == null && detF == null) return null;
  const blend = (e, d) => e == null ? d : d == null ? e : .65 * e + .35 * d;
  const pp = P.map((_, i) => blend(avg(pointEns[i]), avg(pointDet[i])) ?? 0);
  let worst = 0; pp.forEach((v, i) => { if (v > pp[worst]) worst = i; });
  let gust = null, tmin = null, tmax = null;
  if (W.B) P.forEach((p, i) => { const d = W.B[loc(i)]; if (!d) return; const k = new Date(p.t); k.setMinutes(0, 0, 0); const ii = idxOf(d)[hkey(k)]; if (ii == null) return; const g = d.hourly.wind_gusts_10m[ii], t = d.hourly.temperature_2m[ii]; if (g != null) gust = Math.max(gust ?? 0, g); if (t != null) { tmin = Math.min(tmin ?? 99, t); tmax = Math.max(tmax ?? -99, t); } });
  return { risk: blend(ensP, detF), ensP, detF, ensOut, detOut, pp, worst: P[worst], worstP: pp[worst], gust, tmin, tmax, heavy: detOut.filter(x => x.mm >= HEAVY).length };
}
function verdict(r) {
  const p = r.risk;
  if (p < .15) return ['Pode ir tranquilo', 'risco baixo de chuva'];
  if (p < .35) return ['Risco baixo', 'vale levar a capa'];
  if (p < .6) return ['Incerto', 'modelos divergem; leve capa e acompanhe o radar'];
  return ['Chuva provável', 'considere outro horário ou ir de carro'];
}

/* ---------- consulta completa ---------- */
async function check(q, o, progress = () => {}) {
  if (!labelOf(q.dest) && !(isObj(q.dest) && q.dest.lat != null)) throw new Error('Falta o destino.');
  progress('Localizando lugares…');
  const vias = (q.vias || (q.via ? [q.via] : [])).filter(v => labelOf(v) || (isObj(v) && v.lat != null));
  const [A, B, ...V] = await Promise.all([resolvePlace(q.orig, o), resolvePlace(q.dest, o), ...vias.map(v => resolvePlace(v, o))]);
  const short = (x, r) => (labelOf(x) || r.name).split(',')[0];
  const fromName = short(q.orig, A), toName = short(q.dest, B), pts = [A, ...V, B], legs = [];
  progress('Traçando rota…');
  const r1 = await route(pts), r2 = q.back ? await route(pts.slice().reverse()) : null;
  const hex = hexSize(Math.max(r1.distance, r2 ? r2.distance : 0) / 1000), pause = o.pausa || 0;
  legs.push({ label: 'Ida', from: fromName, to: toName, s: sample(r1, q.dep, hex, pause) });
  if (r2) legs.push({ label: 'Volta', from: toName, to: fromName, s: sample(r2, q.back, hex, pause) });
  if (legs.some(l => l.s.pts[l.s.pts.length - 1].tOut < Date.now() - 3600e3)) throw new Error('Esse horário já passou. Diga “amanhã” ou outro horário.');
  /* cada célula é consultada uma vez, mesmo se ida e volta passarem por ela */
  const all = [], byKey = {}; let tMin = Infinity, tMax = -Infinity;
  legs.forEach(l => l.s.pts.forEach(p => { if (byKey[p.key] == null) { byKey[p.key] = all.length; all.push({ lat: p.lat, lon: p.lon }); } p.li = byKey[p.key]; tMin = Math.min(tMin, +p.tIn); tMax = Math.max(tMax, +p.tOut); }));
  progress('Consultando ' + (ENS.length + DET.length + 1) + ' fontes em ' + all.length + ' células de ' + String(hex).replace('.', ',') + ' km…');
  const W = await weather(all, tMin, tMax);
  legs.forEach(l => l.res = analyse(l.s, W));
  return { hex, cells: all.length, places: { A, B, V }, legs, okE: W.E.filter(e => e.ok).length, okD: W.D.filter(e => e.ok).length, nE: ENS.length, nD: DET.length };
}
function summary(legs, pre) {
  const out = pre ? [pre] : [];
  legs.forEach(L => {
    const r = L.res; if (!r) { out.push(L.label + ': sem previsão para esse horário.'); return; }
    let s = `${L.label}, ${L.from} a ${L.to}, saída ${hmSay(L.s.pts[0].tIn)}. ${verdict(r)[0]}: ${Math.round(r.risk * 100)} por cento de chance de chuva no trajeto.`;
    if (r.worstP >= .15) s += ` Maior risco por volta de ${hmSay(r.worst.t)}${r.worst.road ? ', na ' + r.worst.road.replace(/^BR-?/, 'BR ') : ''}.`;
    s += ` ${r.detOut.filter(x => x.mm >= THR).length} de ${r.detOut.length} modelos indicam chuva.`;
    if (r.gust != null && r.gust >= 45) s += ` Atenção: rajadas até ${Math.round(r.gust)} quilômetros por hora.`;
    if (r.tmin != null) s += ` Temperatura entre ${Math.round(r.tmin)} e ${Math.round(r.tmax)} graus.`;
    out.push(s);
  });
  return out.join(' ');
}

const VERSION = '1.4.0', BUILD = '2026-12-05';
const PD = { VERSION, BUILD, hexSize, photon, reverse, labelOf, atTime, TZ, THR, ENS, DET, DIAS, pad, ymd, hm, hmSay, norm, parse, favDepOn, nextDep, favQuery, favWhen, geocode, resolvePlace, check, verdict, summary };
if (typeof module !== 'undefined' && module.exports) module.exports = PD; else G.PD = PD;
})(typeof globalThis !== 'undefined' ? globalThis : this);
