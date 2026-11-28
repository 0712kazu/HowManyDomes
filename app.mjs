import { DOME_AREA, MAX_DRAWN_DOMES, REFERENCE_ZOOM, SPRITE, domeHundredths, placeDomes, spriteFractions, spriteSize } from './placement.mjs';

const get = id => document.getElementById(id);
const query = get('query');
const searchBox = query.closest('.search-box');
const suggestions = get('suggestions');
const suggestionPanel = get('suggestion-panel');
const facilityBrowser = get('facility-browser');
const prefectureFilter = get('facility-prefecture');
const municipalityFilter = get('facility-municipality');
const categoryFilter = get('facility-category');
const facilityList = get('facility-list');
const searchMore = get('search-more');
const toggle = get('show-domes');
const nameMode = get('name-mode');
const areaMode = get('area-mode');
const areaForm = get('area-panel');
const appState = { mode: 'name', selected: null, areaResult: null, overlay: { name: true, area: true } };
const formatArea = new Intl.NumberFormat('ja-JP', { maximumFractionDigits: 2 });
const formatCount = new Intl.NumberFormat('ja-JP', { maximumFractionDigits: 2 });
const formatDomes = new Intl.NumberFormat('ja-JP', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const compactNumber = new Intl.NumberFormat('ja-JP', { maximumSignificantDigits: 8 });
const areaText = n => n >= 10_000 ? `${formatArea.format(n / 1_000_000)} km²` : `${compactNumber.format(n)} m²`;
const normalize = text => text.normalize('NFKC').toLowerCase().replace(/[\s()・.\-]/g, '')
  .replace(/[ァ-ヶ]/g, kana => String.fromCharCode(kana.charCodeAt(0) - 0x60));
const isFacility = item => Boolean(item.kind);
const locationLabel = ({ prefecture, municipality, ward }) => `${prefecture} ${municipality}${ward ? ' ' + ward : ''}`;
const placeContext = item => isFacility(item)
  ? item.locations.map(locationLabel).join('／')
  : item.prefecture;
const description = item => [placeContext(item), item.categoryLabel, item.review && '輪郭確認中'].filter(Boolean).join(' · ');
const PAGE_SIZE = 30;
const prefRegions = new Map();
const facilityCategories = new Map();
const byName = new Intl.Collator('ja', { numeric: true });

async function json(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
  return response.json();
}

let municipalities = [];
let facilities = [];
let matches = [];
let remainingMatches = [];
let activeSuggestion = -1;
let composing = false;
let facilityCatalogPending = true;
let browsePage = 0;

function closeSuggestions() {
  matches = [];
  remainingMatches = [];
  activeSuggestion = -1;
  suggestionPanel.hidden = true;
  searchMore.hidden = true;
  query.setAttribute('aria-expanded', 'false');
  query.removeAttribute('aria-activedescendant');
}

function selectPlace(item) {
  appState.selected = item;
  query.value = item.name;
  closeSuggestions();
  facilityBrowser.open = false;
  get('search-message').textContent = '';
  showResult();
  if (window.matchMedia('(max-width: 700px)').matches) {
    if (document.activeElement === query) query.blur();
    get('name').focus({ preventScroll: true });
    requestAnimationFrame(() => get('result').scrollIntoView({ block: 'start' }));
  }
}

function prepareFacilityBrowser() {
  for (const facility of facilities) {
    for (const { prefCode, prefecture, municipality } of facility.locations) {
      if (!prefRegions.has(prefCode)) prefRegions.set(prefCode, { prefecture, municipalities: new Set() });
      prefRegions.get(prefCode).municipalities.add(municipality);
    }
  }
  for (const [code, region] of [...prefRegions].sort(([a], [b]) => a.localeCompare(b))) {
    prefectureFilter.add(new Option(region.prefecture, code));
  }
  for (const [key, label] of facilityCategories) categoryFilter.add(new Option(label, key));
  facilityBrowser.hidden = !facilities.length;
}

function resetMunicipalityFilter() {
  const region = prefRegions.get(prefectureFilter.value);
  municipalityFilter.replaceChildren(new Option(region ? 'すべての市区町村' : '先に都道府県を選択', ''));
  municipalityFilter.disabled = !region;
  if (region) {
    for (const name of [...region.municipalities].sort(byName.compare)) municipalityFilter.add(new Option(name, name));
  }
}

function filterFacilities() {
  const pref = prefectureFilter.value;
  const municipality = municipalityFilter.value;
  const category = categoryFilter.value;
  return facilities.filter(item => {
    if (category && item.category !== category && !(category === 'theme-park' && item.alsoThemePark)) return false;
    if (!pref) return true;
    return item.locations.some(location => location.prefCode === pref && (!municipality || location.municipality === municipality));
  });
}

function nameRank(item, term) {
  let rank = Infinity;
  for (const key of item.searchKeys) {
    const index = key.indexOf(term);
    if (key === term) return 0;
    if (index >= 0) rank = Math.min(rank, index === 0 ? 1 : 2);
  }
  return rank;
}

function renderFacilityList() {
  const found = filterFacilities();
  const start = browsePage * PAGE_SIZE;
  const end = Math.min(start + PAGE_SIZE, found.length);
  get('facility-browse-count').textContent = found.length
    ? `${formatCount.format(found.length)}件の施設 · ${start + 1}〜${end}件`
    : '条件に合う施設が見つかりません。';
  get('facility-pages').hidden = found.length <= PAGE_SIZE;
  get('facility-prev').disabled = start === 0;
  get('facility-next').disabled = end === found.length;
  facilityList.replaceChildren(...found.slice(start, end).map(item => {
    const row = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    const context = document.createElement('small');
    context.textContent = description(item);
    button.append(item.name, context);
    button.addEventListener('click', () => {
      selectPlace(item);
      if (!window.matchMedia('(max-width: 700px)').matches) {
        facilityBrowser.querySelector('summary').focus({ preventScroll: true });
      }
    });
    row.append(button);
    return row;
  }));
  facilityList.scrollTop = 0;
}

function filtersChanged() {
  browsePage = 0;
  const active = Boolean(prefectureFilter.value || municipalityFilter.value || categoryFilter.value);
  get('clear-filters').hidden = !active;
  get('filter-mark').hidden = !active;
  if (facilityBrowser.open) renderFacilityList();
}

prefectureFilter.addEventListener('change', () => { resetMunicipalityFilter(); filtersChanged(); });
municipalityFilter.addEventListener('change', filtersChanged);
categoryFilter.addEventListener('change', filtersChanged);
facilityBrowser.addEventListener('toggle', () => { if (facilityBrowser.open) renderFacilityList(); });
get('clear-filters').addEventListener('click', () => {
  prefectureFilter.value = '';
  categoryFilter.value = '';
  resetMunicipalityFilter();
  filtersChanged();
  prefectureFilter.focus();
});
get('facility-prev').addEventListener('click', () => { browsePage--; renderFacilityList(); });
get('facility-next').addEventListener('click', () => { browsePage++; renderFacilityList(); });
searchMore.addEventListener('click', () => {
  const firstNewIndex = matches.length;
  appendSuggestions(PAGE_SIZE);
  const firstNew = suggestions.children[firstNewIndex];
  if (!firstNew) return;
  suggestions.scrollTop = firstNew.offsetTop - suggestions.firstElementChild.offsetTop;
  if (searchMore.hidden) firstNew.firstElementChild.focus({ preventScroll: true });
});

function findMatches() {
  const term = normalize(query.value);
  closeSuggestions();
  get('search-message').textContent = '';
  if (!term) return;
  remainingMatches = [...municipalities, ...facilities]
    .map(item => ({ item, rank: nameRank(item, term) }))
    .filter(match => Number.isFinite(match.rank)).sort((a, b) => a.rank - b.rank)
    .map(match => match.item);
  if (!remainingMatches.length) {
    get('search-message').textContent = facilityCatalogPending
      ? '施設データを読み込んでいます…'
      : '一致する自治体・施設が見つかりません。';
    return;
  }
  suggestions.replaceChildren();
  appendSuggestions(8);
  suggestionPanel.hidden = false;
  suggestions.scrollTop = 0;
  query.setAttribute('aria-expanded', 'true');
}

function appendSuggestions(limit) {
  const start = matches.length;
  const added = remainingMatches.splice(0, limit);
  matches.push(...added);
  suggestions.append(...added.map((item, index) => {
    const option = document.createElement('li');
    option.id = `place-suggestion-${start + index}`;
    option.setAttribute('role', 'option');
    option.setAttribute('aria-selected', 'false');
    const button = document.createElement('button');
    button.type = 'button';
    button.tabIndex = -1;
    const context = document.createElement('small');
    context.textContent = description(item);
    button.append(item.name, context);
    // WebKit can suppress the compatibility click when touch pointerdown is canceled.
    button.addEventListener('pointerdown', event => {
      if (event.pointerType === 'mouse') event.preventDefault();
    });
    button.addEventListener('click', () => selectPlace(item));
    option.append(button);
    return option;
  }));
  searchMore.hidden = !remainingMatches.length;
  searchMore.textContent = `検索候補をもっと見る（残り${formatCount.format(remainingMatches.length)}件）`;
}

query.addEventListener('compositionstart', () => { composing = true; });
query.addEventListener('compositionend', () => { composing = false; findMatches(); });
query.addEventListener('input', () => { if (!composing) findMatches(); });
function reopenSuggestions() {
  if (suggestionPanel.hidden && !composing) findMatches();
}
query.addEventListener('focus', reopenSuggestions);
query.addEventListener('click', reopenSuggestions);
document.addEventListener('pointerdown', event => {
  if (!searchBox.contains(event.target)) closeSuggestions();
});
document.addEventListener('focusin', event => {
  if (event.target !== document.body && !searchBox.contains(event.target)) closeSuggestions();
});
query.addEventListener('keydown', event => {
  if (event.isComposing || composing) return;
  if (event.key === 'Escape') {
    if (!suggestionPanel.hidden) event.preventDefault();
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
    const option = suggestions.children[activeSuggestion];
    query.setAttribute('aria-activedescendant', option.id);
    option.scrollIntoView({ block: 'nearest' });
  } else if (event.key === 'Enter' && matches.length) {
    event.preventDefault();
    selectPlace(matches[Math.max(0, activeSuggestion)]);
  }
});

function setMode(mode) {
  appState.mode = mode;
  const byArea = mode === 'area';
  nameMode.setAttribute('aria-pressed', String(!byArea));
  areaMode.setAttribute('aria-pressed', String(byArea));
  get('name-panel').hidden = byArea;
  areaForm.hidden = !byArea;
  closeSuggestions();
  if (byArea && !appState.areaResult && municipalities.length) compareArea();
  else showResult();
}
nameMode.addEventListener('click', () => setMode('name'));
areaMode.addEventListener('click', () => setMode('area'));

function compareArea() {
  const input = get('area').value.normalize('NFKC').trim();
  const value = Number(input.replaceAll(',', ''));
  const unit = Number(get('unit').value);
  const area = value * unit;
  if (!/^(?:(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(input)
    || !Number.isFinite(area) || area <= 0 || area > Number.MAX_SAFE_INTEGER) {
    get('area-error').textContent = '正の面積を入力してください。カンマを使う場合は3桁ずつ区切ってください。';
    return;
  }
  if (!municipalities.length) return;
  const nearest = municipalities.map(item => ({ item, difference: Math.abs(item.area - area) }))
    .sort((a, b) => a.difference - b.difference).slice(0, 5);
  appState.areaResult = { hundredths: domeHundredths(value, unit), nearest };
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
const municipalityAttribution = '<a href="https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N03-2026.html">国土交通省・国土数値情報（行政区域）</a>';
const facilityAttribution = '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>';
const map = L && L.map('map', { zoomControl: false, zoomAnimation: false, minZoom: 5, maxZoom: 19, zoomSnap: 0.25 });
let fitBounds;
let keepFit = true;
let fitting = false;
if (map) {
  map.setView([36.6, 138], 5);
  L.tileLayer('https://cyberjapandata.gsi.go.jp/xyz/pale/{z}/{x}/{y}.png', {
    maxNativeZoom: 18, maxZoom: 19,
    attribution: '<a href="https://maps.gsi.go.jp/development/ichiran.html#pale">国土地理院（淡色地図）</a>',
  }).addTo(map);
  L.control.zoom({ position: 'topright', zoomInTitle: '拡大', zoomOutTitle: '縮小' }).addTo(map);
  L.control.scale({ imperial: false, position: 'bottomleft' }).addTo(map);
  map.createPane('boundary');
  map.getPane('boundary').style.zIndex = '460';
  map.on('movestart zoomstart', () => {
    if (!fitting) keepFit = false;
  });
  new ResizeObserver(() => {
    if (keepFit && fitBounds) fitSelection();
    else map.invalidateSize({ animate: false });
  }).observe(get('map'));
} else {
  setMapStatus('地図を読み込めませんでした。面積と換算結果は表示できます。');
}

const canvas = document.createElement('canvas');
canvas.className = 'dome-canvas';
canvas.setAttribute('aria-hidden', 'true');
const ctx = canvas.getContext('2d');
if (map) map.getContainer().append(canvas);
const sprite = new Image();
let positions = [];
let paintQueued = false;
let fractions;
let spriteFailed = false;
const fullArtwork = { width: SPRITE.width, centerX: SPRITE.width / 2, centerY: SPRITE.height / 2 };

function artworkFor(part) {
  if (part === 100) return fullArtwork;
  if (fractions?.[part]) return fractions[part];
  const width = SPRITE.width * part / 100;
  return { width, centerX: width / 2, centerY: fullArtwork.centerY };
}

function updateSpriteError() {
  get('sprite-error').hidden = !spriteFailed || !toggle.checked;
}

sprite.addEventListener('load', () => {
  const sample = document.createElement('canvas');
  const { x, y, width, height } = SPRITE;
  sample.width = width;
  sample.height = height;
  const sampleCtx = sample.getContext('2d');
  if (sampleCtx) {
    sampleCtx.drawImage(sprite, x, y, width, height, 0, 0, width, height);
    fractions = spriteFractions(sampleCtx.getImageData(0, 0, width, height).data, width, height);
  }
  if (currentOutline) {
    updateFitBounds();
    if (keepFit) fitSelection();
  }
  schedulePaint();
});
sprite.addEventListener('error', () => {
  spriteFailed = true;
  updateSpriteError();
});
sprite.src = './assets/tokyo-dome.png';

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
    const artwork = artworkFor(mark.part);
    const left = x - w * artwork.centerX / SPRITE.width;
    const top = y - h * artwork.centerY / SPRITE.height;
    const visibleWidth = w * artwork.width / SPRITE.width;
    if (left + visibleWidth < 0 || left > width || top + h < 0 || top > height) continue;
    if (w < 2) {
      const dotWidth = w * mark.part / 100;
      ctx.fillRect(x - dotWidth / 2, y - h / 2, dotWidth, h);
    } else {
      ctx.drawImage(sprite, SPRITE.x, SPRITE.y, artwork.width, SPRITE.height, left, top, visibleWidth, h);
    }
  }
}

const boundaryCollections = new Map();
async function getBoundary(item) {
  if (isFacility(item)) {
    const id = /^(way|relation)\/([1-9]\d*)$/.exec(item.id);
    if (!id) throw new Error(`Invalid OSM ID: ${item.id}`);
    const [, type, number] = id;
    const folder = item.kind === 'theme-park' ? 'theme-parks' : 'facilities';
    const feature = await json(`./data/osm-facilities/geometry/${folder}/${type}/${number.slice(-2)}/${number}.geojson`);
    if (feature.properties?.id !== item.id) throw new Error(`Unexpected facility boundary: ${item.id}`);
    return feature;
  }
  const url = `./data/${item.prefCode}.geojson`;
  if (!boundaryCollections.has(url)) {
    const loaded = json(url).catch(error => {
      boundaryCollections.delete(url);
      throw error;
    });
    boundaryCollections.set(url, loaded);
  }
  const collection = await boundaryCollections.get(url);
  return collection.features.find(row => row.properties.code === item.code);
}

let currentOutline;
let currentGeometry;
let requestId = 0;
let renderedHundredths = 0;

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
  if (currentGeometry.hundredths === renderedHundredths) {
    schedulePaint();
    return;
  }
  const shown = Math.min(MAX_DRAWN_DOMES * 100, renderedHundredths);
  const lastPart = shown % 100;
  const count = Math.ceil(shown / 100);
  const bounds = currentOutline.getBounds();
  const center = map.project(bounds.getCenter(), REFERENCE_ZOOM);
  positions = placeDomes(projectedCoordinates(currentGeometry.feature), [center.x, center.y],
    count, currentGeometry.boundaryArea, shown * DOME_AREA / 100)
    .map(([x, y], index) => ({ x, y, ...spriteSize(y), part: index === count - 1 && lastPart ? lastPart : 100 }));
  currentGeometry.hundredths = renderedHundredths;
  schedulePaint();
}

function overlayNote(hundredths) {
  if (hundredths === 0) return '小数点以下2桁では0.00個分となるため、地図にドームは表示されません。';
  if (hundredths > MAX_DRAWN_DOMES * 100) return `地図上では最大${formatCount.format(MAX_DRAWN_DOMES)}個を表示します。`;
  return '';
}

function updateFitBounds() {
  if (!currentOutline) return;
  fitBounds = currentOutline.getBounds();
  if (!toggle.checked || !positions.length) return;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const { x, y, width, height, part } of positions) {
    const artwork = artworkFor(part);
    const left = x - width * artwork.centerX / SPRITE.width;
    const top = y - height * artwork.centerY / SPRITE.height;
    minX = Math.min(minX, left);
    minY = Math.min(minY, top);
    maxX = Math.max(maxX, left + width * artwork.width / SPRITE.width);
    maxY = Math.max(maxY, top + height);
  }
  fitBounds.extend(map.unproject([minX, minY], REFERENCE_ZOOM));
  fitBounds.extend(map.unproject([maxX, maxY], REFERENCE_ZOOM));
}

function fitSelection() {
  if (!fitBounds) return;
  fitting = true;
  try {
    // Sidebar disclosure and focus changes can resize the map before the
    // ResizeObserver callback; measure the live container before choosing zoom.
    map.invalidateSize({ animate: false });
    map.fitBounds(fitBounds, { padding: [24, 26], maxZoom: 16, animate: false });
  } finally {
    fitting = false;
  }
}

async function updateMap(item, hundredths) {
  if (!map) return;
  const ticket = ++requestId;
  if (currentOutline) map.removeLayer(currentOutline);
  currentOutline = null;
  currentGeometry = null;
  fitBounds = null;
  positions = [];
  renderedHundredths = hundredths;
  schedulePaint();
  setMapStatus('輪郭を読み込んでいます…');
  try {
    const feature = await getBoundary(item);
    if (ticket !== requestId) return;
    if (!feature) throw new Error(`Boundary unavailable: ${item.id ?? item.code}`);
    currentOutline = L.geoJSON(feature, {
      pane: 'boundary', interactive: false,
      attribution: isFacility(item) ? facilityAttribution : municipalityAttribution,
      style: { color: '#194fd2', weight: 2.6, opacity: 0.88, fillColor: '#81aff8', fillOpacity: 0.15 },
    }).addTo(map);
    currentGeometry = { feature, boundaryArea: item.area };
    updateDomes();
    updateFitBounds();
    keepFit = true;
    fitSelection();
    setMapStatus('');
  } catch (error) {
    if (ticket !== requestId) return;
    setMapStatus('選んだ場所の輪郭を表示できませんでした。');
    console.error(error);
  }
}

toggle.addEventListener('change', () => {
  appState.overlay[appState.mode] = toggle.checked;
  updateSpriteError();
  updateDomes();
  updateFitBounds();
  if (keepFit) fitSelection();
});

function showResult() {
  const byArea = appState.mode === 'area';
  const comparison = appState.areaResult;
  const item = byArea ? comparison?.nearest[0].item : appState.selected;
  get('result').hidden = !item;
  get('overlay-panel').hidden = !item || !map;
  get('nearby').hidden = !item || !byArea;
  if (!item) return;
  const hundredths = byArea ? comparison.hundredths : domeHundredths(item.area);
  get('result-kicker').hidden = !byArea;
  get('result-context').textContent = placeContext(item);
  const name = get('name');
  name.textContent = item.name;
  name.classList.toggle('facility-name', isFacility(item));
  get('result-category').textContent = item.categoryLabel ?? '';
  get('boundary-review').hidden = !item.review;
  get('place-area').textContent = areaText(item.area);
  get('difference').textContent = byArea ? `差 ${areaText(comparison.nearest[0].difference)}` : '';
  get('park-source').hidden = !isFacility(item);
  if (isFacility(item)) get('park-source-link').href = `https://www.openstreetmap.org/${item.id}`;
  get('conversion-label').textContent = byArea ? '入力した面積の東京ドーム換算' : '東京ドーム';
  const count = get('dome-count');
  count.textContent = formatDomes.format(hundredths / 100);
  count.classList.toggle('compact', count.textContent.length > 6);
  toggle.checked = appState.overlay[appState.mode];
  updateSpriteError();
  get('overlay-note').textContent = overlayNote(hundredths);
  if (byArea) {
    get('nearby-list').replaceChildren(...comparison.nearest.map(({ item: row }) => {
      const li = document.createElement('li');
      li.textContent = `${row.prefecture} ${row.name} · ${areaText(row.area)}`;
      return li;
    }));
  }
  updateMap(item, hundredths);
}

void Promise.allSettled([
  json('./data/osm-theme-parks/index.json'),
  json('./data/osm-facilities/index.json'),
]).then(([themeParks, expanded]) => {
  facilityCatalogPending = false;
  const catalog = new Map();
  if (themeParks.status === 'fulfilled') {
    const category = 'theme-park';
    facilityCategories.set(category, '遊園地・テーマパーク');
    for (const item of themeParks.value) catalog.set(item.id, {
      ...item, kind: category, category, categoryLabel: facilityCategories.get(category),
    });
  }
  if (expanded.status === 'fulfilled') {
    const { categories, locations, facilities: additional } = expanded.value;
    for (const [key, label] of categories) facilityCategories.set(key, label);
    for (const item of additional) {
      const theme = catalog.get(item.id);
      catalog.set(item.id, {
        ...item, kind: 'facility', alsoThemePark: Boolean(theme),
        categoryLabel: [facilityCategories.get(item.category), theme?.categoryLabel].filter(Boolean).join('／'),
        locations: item.locationIds.map(id => locations[id]),
        aliases: [...(item.aliases ?? []), ...(theme ? [theme.name, ...theme.aliases] : [])],
      });
    }
  }
  facilities = [...catalog.values()].map(item => ({ ...item, searchKeys: [...new Set([item.name, ...(item.aliases ?? [])].map(normalize))] }))
    .sort((a, b) => byName.compare(a.name, b.name));
  prepareFacilityBrowser();
  if (themeParks.status === 'rejected' || expanded.status === 'rejected') {
    const status = get('facility-search-status');
    status.textContent = '一部の施設データを読み込めませんでした。ページを再読み込みしてください。';
    status.hidden = false;
  }
  if (document.activeElement === query && !composing && query.value !== appState.selected?.name) findMatches();
}).catch(error => {
  facilityCatalogPending = false;
  const status = get('facility-search-status');
  status.textContent = '施設データを読み込めませんでした。自治体は検索できます。';
  status.hidden = false;
  console.error(error);
});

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
