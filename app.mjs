import { DOME_AREA, MAX_DRAWN_DOMES, REFERENCE_ZOOM, SPRITE, placeDomes, spriteSize } from './placement.mjs';

const get = id => document.getElementById(id);
const query = get('query');
const suggestions = get('suggestions');
const toggle = get('show-domes');
const municipalityMode = get('municipality-mode');
const areaMode = get('area-mode');
const areaForm = get('area-panel');
const appState = { mode: 'municipality', selected: null, areaResult: null, overlay: { municipality: true, area: true } };
const formatArea = new Intl.NumberFormat('ja-JP', { maximumFractionDigits: 2 });
const formatCount = new Intl.NumberFormat('ja-JP', { maximumFractionDigits: 2 });
const compactNumber = new Intl.NumberFormat('ja-JP', { maximumSignificantDigits: 8 });
const areaText = n => n >= 10_000 ? `${formatArea.format(n / 1_000_000)} km²` : `${compactNumber.format(n)} m²`;
const normalize = text => text.normalize('NFKC').trim().replace(/[\s()・]/g, '').replace(/[ァ-ヶ]/g, kana => String.fromCharCode(kana.charCodeAt(0) - 0x60));

async function json(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
  return response.json();
}

let municipalities = [];
let matches = [];
let activeSuggestion = -1;
let composing = false;

function closeSuggestions() {
  matches = [];
  activeSuggestion = -1;
  suggestions.hidden = true;
  query.setAttribute('aria-expanded', 'false');
  query.removeAttribute('aria-activedescendant');
}

function selectMunicipality(item) {
  appState.selected = item;
  query.value = item.name;
  closeSuggestions();
  get('search-message').textContent = '';
  showResult();
}

function findMatches() {
  const term = normalize(query.value);
  closeSuggestions();
  get('search-message').textContent = '';
  if (!term) return;
  matches = municipalities
    .map(item => ({ item, rank: item.searchKeys.reduce((rank, key) => {
      const index = key.indexOf(term);
      return index < 0 ? rank : Math.min(rank, key === term ? 0 : index === 0 ? 1 : 2);
    }, Infinity) }))
    .filter(match => Number.isFinite(match.rank))
    .sort((a, b) => a.rank - b.rank)
    .slice(0, 8)
    .map(match => match.item);
  if (!matches.length) {
    get('search-message').textContent = '一致する自治体が見つかりません。';
    return;
  }
  suggestions.replaceChildren(...matches.map((item, index) => {
    const option = document.createElement('li');
    option.id = `municipality-suggestion-${index}`;
    option.setAttribute('role', 'option');
    option.setAttribute('aria-selected', 'false');
    const prefecture = document.createElement('small');
    prefecture.textContent = item.prefecture;
    option.append(item.name, prefecture);
    option.addEventListener('pointerdown', event => event.preventDefault());
    option.addEventListener('click', () => selectMunicipality(item));
    return option;
  }));
  suggestions.hidden = false;
  query.setAttribute('aria-expanded', 'true');
}

query.addEventListener('compositionstart', () => { composing = true; });
query.addEventListener('compositionend', () => { composing = false; findMatches(); });
query.addEventListener('input', () => { if (!composing) findMatches(); });
query.addEventListener('blur', closeSuggestions);
query.addEventListener('keydown', event => {
  if (event.isComposing || composing) return;
  if (event.key === 'Escape') {
    closeSuggestions();
  } else if (['ArrowDown', 'ArrowUp'].includes(event.key)) {
    if (!matches.length) findMatches();
    if (!matches.length) return;
    event.preventDefault();
    const step = event.key === 'ArrowDown' ? 1 : -1;
    activeSuggestion = (activeSuggestion + (activeSuggestion < 0 && step < 0 ? 0 : step) + matches.length) % matches.length;
    Array.from(suggestions.children, (option, index) => {
      option.setAttribute('aria-selected', String(index === activeSuggestion));
    });
    query.setAttribute('aria-activedescendant', suggestions.children[activeSuggestion].id);
  } else if (event.key === 'Enter' && matches.length) {
    event.preventDefault();
    selectMunicipality(matches[Math.max(0, activeSuggestion)]);
  }
});

function setMode(mode) {
  appState.mode = mode;
  const byArea = mode === 'area';
  municipalityMode.setAttribute('aria-pressed', String(!byArea));
  areaMode.setAttribute('aria-pressed', String(byArea));
  get('municipality-panel').hidden = byArea;
  areaForm.hidden = !byArea;
  closeSuggestions();
  if (byArea && !appState.areaResult && municipalities.length) compareArea();
  else showResult();
}
municipalityMode.addEventListener('click', () => setMode('municipality'));
areaMode.addEventListener('click', () => setMode('area'));

function compareArea() {
  const input = get('area').value.normalize('NFKC').trim().replaceAll(',', '');
  const area = Number(input) * Number(get('unit').value);
  if (!/^(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(input) || !Number.isFinite(area) || area <= 0 || area > Number.MAX_SAFE_INTEGER) {
    get('area-error').textContent = '有効な正の面積を入力してください。';
    return;
  }
  if (!municipalities.length) return;
  const nearest = municipalities.map(item => ({ item, difference: Math.abs(item.area - area) }))
    .sort((a, b) => a.difference - b.difference).slice(0, 5);
  appState.areaResult = { area, nearest };
  get('area-error').textContent = '';
  showResult();
}
areaForm.addEventListener('submit', event => { event.preventDefault(); compareArea(); });

const mapStatus = get('map-status');
function setMapStatus(message) {
  mapStatus.textContent = message;
  mapStatus.hidden = !message;
}

const L = window.L;
const map = L && L.map('map', { zoomControl: false, zoomAnimation: false, minZoom: 5, maxZoom: 19, zoomSnap: 0.25 });
if (map) {
  map.setView([36.6, 138], 5);
  L.tileLayer('https://cyberjapandata.gsi.go.jp/xyz/pale/{z}/{x}/{y}.png', {
    maxNativeZoom: 18, maxZoom: 19,
    attribution: '<a href="https://maps.gsi.go.jp/development/ichiran.html">地理院地図</a> · <a href="https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N03-2026.html">国土数値情報（行政区域）</a>',
  }).addTo(map);
  L.control.zoom({ position: 'topright', zoomInTitle: '拡大', zoomOutTitle: '縮小' }).addTo(map);
  L.control.scale({ imperial: false, position: 'bottomleft' }).addTo(map);
  map.createPane('boundary');
  map.getPane('boundary').style.zIndex = '460';
  new ResizeObserver(() => map.invalidateSize({ pan: false })).observe(get('map'));
} else {
  setMapStatus('地図を読み込めませんでした。面積と換算結果は表示できます。');
}

const canvas = document.createElement('canvas');
canvas.className = 'dome-canvas';
canvas.setAttribute('aria-hidden', 'true');
const ctx = canvas.getContext('2d');
if (map) map.getContainer().append(canvas);
const sprite = new Image();
sprite.src = './assets/tokyo-dome.png';
sprite.addEventListener('load', schedulePaint);
let positions = [];
let paintQueued = false;

function schedulePaint() {
  if (!map || paintQueued) return;
  paintQueued = true;
  requestAnimationFrame(() => {
    paintQueued = false;
    paintDomes();
  });
}
if (map) map.on('move zoom resize', schedulePaint);

function paintDomes() {
  const { x: width, y: height } = map.getSize();
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  if (!ctx || !width || !height) return;
  if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
  }
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, width, height);
  canvas.dataset.domeCount = toggle.checked ? String(positions.length) : '0';
  if (!toggle.checked || !sprite.complete || !sprite.naturalWidth) return;
  const factor = map.getZoomScale(map.getZoom(), REFERENCE_ZOOM);
  const origin = map.getPixelBounds().min;
  ctx.fillStyle = '#6b9ab6';
  for (const mark of positions) {
    const x = mark.x * factor - origin.x;
    const y = mark.y * factor - origin.y;
    const w = mark.width * factor;
    const h = mark.height * factor;
    if (x + w / 2 < 0 || x - w / 2 > width || y + h / 2 < 0 || y - h / 2 > height) continue;
    if (w < 2) ctx.fillRect(x - w / 2, y - h / 2, w, h);
    else ctx.drawImage(sprite, SPRITE.x, SPRITE.y, SPRITE.width, SPRITE.height, x - w / 2, y - h / 2, w, h);
  }
}

const boundariesByPrefecture = new Map();
function getBoundaries(prefCode) {
  if (!boundariesByPrefecture.has(prefCode)) {
    const loaded = json(`./data/${prefCode}.geojson`).catch(error => {
      boundariesByPrefecture.delete(prefCode);
      throw error;
    });
    boundariesByPrefecture.set(prefCode, loaded);
  }
  return boundariesByPrefecture.get(prefCode);
}

let currentOutline;
let currentGeometry;
let requestId = 0;
let renderedArea = 0;

function projectedCoordinates(feature) {
  const { type, coordinates } = feature.geometry;
  const polygons = type === 'Polygon' ? [coordinates] : coordinates;
  return polygons.map(polygon => polygon.map(ring => ring.map(([lng, lat]) => {
    const position = map.project([lat, lng], REFERENCE_ZOOM);
    return [position.x, position.y];
  })));
}

function updateDomes() {
  if (!map) return;
  if (!toggle.checked || !currentGeometry) { schedulePaint(); return; }
  if (currentGeometry.area === renderedArea && currentGeometry.positionsReady) {
    schedulePaint();
    return;
  }
  const count = Math.min(MAX_DRAWN_DOMES, Math.round(renderedArea / DOME_AREA));
  const bounds = currentOutline.getBounds();
  const center = map.project(bounds.getCenter(), REFERENCE_ZOOM);
  positions = placeDomes(projectedCoordinates(currentGeometry.feature), [center.x, center.y], count, currentGeometry.municipalityArea)
    .map(([x, y]) => ({ x, y, ...spriteSize(y) }));
  currentGeometry.area = renderedArea;
  currentGeometry.positionsReady = true;
  schedulePaint();
}

function overlayNote(count) {
  if (count < 1) return '東京ドーム1個未満のため、ドームの絵は表示されません。';
  if (count > MAX_DRAWN_DOMES) return `地図上では最大${formatCount.format(MAX_DRAWN_DOMES)}個を表示します。`;
  return '絵のシルエット1個が46,755 m²相当。一部は重なり・はみ出しあり。';
}

async function updateMap(item, area) {
  if (!map) return;
  const ticket = ++requestId;
  if (currentOutline) map.removeLayer(currentOutline);
  currentOutline = null;
  currentGeometry = null;
  positions = [];
  renderedArea = area;
  schedulePaint();
  setMapStatus('自治体の境界を読み込んでいます…');
  try {
    const boundaries = await getBoundaries(item.prefCode);
    if (ticket !== requestId) return;
    const feature = boundaries.features.find(row => row.properties.code === item.code);
    if (!feature) throw new Error(`Boundary unavailable: ${item.code}`);
    currentOutline = L.geoJSON(feature, {
      pane: 'boundary', interactive: false,
      style: { color: '#194fd2', weight: 2.6, opacity: 0.88, fillColor: '#81aff8', fillOpacity: 0.15 },
    }).addTo(map);
    currentGeometry = { feature, municipalityArea: item.area };
    updateDomes();
    const fit = currentOutline.getBounds();
    if (toggle.checked && area > item.area * 1.16) {
      for (const { x, y } of positions) fit.extend(map.unproject([x, y], REFERENCE_ZOOM));
    }
    map.fitBounds(fit, { padding: [24, 26], maxZoom: 16, animate: false });
    setMapStatus('');
  } catch (error) {
    if (ticket !== requestId) return;
    setMapStatus('この自治体の地図を表示できませんでした。');
    console.error(error);
  }
}

toggle.addEventListener('change', () => {
  appState.overlay[appState.mode] = toggle.checked;
  updateDomes();
});

function showResult() {
  const byArea = appState.mode === 'area';
  const comparison = appState.areaResult;
  const item = byArea ? comparison?.nearest[0].item : appState.selected;
  get('result').hidden = !item;
  get('overlay-panel').hidden = !item || !map;
  get('nearby').hidden = !item || !byArea;
  if (!item) return;
  const area = byArea ? comparison.area : item.area;
  const equivalents = area / DOME_AREA;
  const rounded = Math.round(equivalents);
  get('result-kicker').hidden = !byArea;
  get('prefecture').textContent = item.prefecture;
  get('name').textContent = item.name;
  get('place-area').textContent = areaText(item.area);
  get('difference').textContent = byArea ? `差 ${areaText(comparison.nearest[0].difference)}` : '';
  get('conversion-label').textContent = byArea ? '入力した面積の東京ドーム換算' : '東京ドーム';
  const useFraction = byArea || equivalents < 1;
  get('dome-prefix').textContent = equivalents < 0.005 ? '' : '約';
  const count = get('dome-count');
  count.textContent = equivalents < 0.005 ? '<0.01' : formatCount.format(useFraction ? equivalents : rounded);
  count.classList.toggle('compact', count.textContent.length > 6);
  count.title = `${formatCount.format(equivalents)}個分`;
  toggle.checked = appState.overlay[appState.mode];
  get('overlay-note').textContent = overlayNote(rounded);
  if (byArea) {
    get('nearby-list').replaceChildren(...comparison.nearest.map(({ item: row }) => {
      const li = document.createElement('li');
      li.textContent = `${row.prefecture} ${row.name} · ${areaText(row.area)}`;
      return li;
    }));
  }
  updateMap(item, area);
}

try {
  municipalities = (await json('./data/municipalities.json')).map(item => ({
    ...item,
    searchKeys: [item.name, item.prefecture + item.name, ...(item.code === '16321' ? ['ふなはしむら'] : [])].map(normalize),
  }));
  query.disabled = false;
  get('compare').disabled = false;
  get('initial-status').hidden = true;
  appState.selected = municipalities.find(item => item.code === '16321');
  if (appState.selected) query.value = appState.selected.name;
  if (appState.mode === 'area') compareArea();
  else showResult();
} catch (error) {
  get('initial-status').textContent = '自治体データを読み込めませんでした。ページを再読み込みしてください。';
  console.error(error);
}
