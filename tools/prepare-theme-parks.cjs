const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { inspectThemeParks, ogr } = require('./theme-park-spatial.cjs');
const { exportBoundary } = require('./facility-boundaries.cjs');

const [source, dataDirectory, output, boundaryOutput = path.join(dataDirectory, 'osm-facilities')] = process.argv.slice(2);
const snapshot = JSON.parse(ogr('ogrinfo', ['-ro', '-json', '-so', source])).metadata[''].OSM_SNAPSHOT_UTC;
assert(snapshot, 'The GeoPackage must identify its OSM snapshot.');
const boundaries = JSON.parse(ogr('ogr2ogr', [
  '-f', 'GeoJSON', '-lco', 'RFC7946=YES', '/vsistdout/', source, 'park_boundaries',
]));
const audit = inspectThemeParks(source, dataDirectory);
const municipalities = new Map(audit.municipalities.map(place => [place.code, place]));
const overlapsByPark = new Map();
for (const { id, code, overlap_m2 } of audit.overlaps) {
  if (!(overlap_m2 > 0)) continue;
  if (!overlapsByPark.has(id)) overlapsByPark.set(id, new Map());
  const amounts = overlapsByPark.get(id);
  amounts.set(code, (amounts.get(code) ?? 0) + overlap_m2);
}
const aliasesById = {
  'way/1282875870': ['ディズニーランド', 'TDL'],
  'way/203538370': ['ディズニーシー', 'TDS'],
  'relation/5695002': ['USJ', 'ユニバ', 'ユニバーサルスタジオジャパン'],
};
const catalog = new Map();
for (const { properties, geometry } of boundaries.features) {
  const { osm_ref: id, area_m2: area } = properties;
  const tags = typeof properties.tags_json === 'string' ? JSON.parse(properties.tags_json) : properties.tags_json;
  const names = [properties.name_ja, properties.name, properties.name_en]
    .map(value => value?.trim()).filter(Boolean);
  if (!names.length) continue;
  assert(/^(way|relation)\/\d+$/.test(id) && area > 0 && Number.isFinite(area), id);
  assert(['Polygon', 'MultiPolygon'].includes(geometry?.type), id);
  const aliases = [tags.alt_name, tags['alt_name:ja'], tags['alt_name:en'], tags.short_name, tags.official_name, tags.loc_name]
    .flatMap(value => value?.split(';') ?? []).map(value => value.trim()).filter(Boolean);
  assert(!catalog.has(id), `Duplicate OSM ID: ${id}`);
  const matches = [...(overlapsByPark.get(id) ?? [])].sort((a, b) => b[1] - a[1]);
  assert(matches.length, `No municipality intersects ${id} (${names[0]}). Review the source before publication.`);
  // Keep the main area and any substantial cross-border coverage. OSM and
  // simplified N03 boundaries can have slight mismatches along a shared edge.
  const locations = matches.filter(([, overlap], index) => index === 0 || overlap / area >= 0.05)
    .map(([code]) => {
      const { prefCode, prefecture, name: municipality } = municipalities.get(code);
      return { code, prefCode, prefecture, municipality };
    });
  catalog.set(id, {
    place: { id, name: names[0], area, locations, aliases: [...names.slice(1), ...aliases, ...(aliasesById[id] ?? [])] },
    feature: { type: 'Feature', properties: { id }, geometry },
  });
}
const reviewedDuplicates = [
  { duplicate: 'way/211459575', preferred: 'way/211459573', reason: '東京サマーランドの同名建物は敷地ポリゴンに完全に含まれる' },
  { duplicate: 'way/361861392', preferred: 'way/539546564', reason: '池の平ファミリーランドの短縮名の面は同施設の全体ポリゴンに完全に含まれる' },
];
for (const { duplicate, preferred, reason } of reviewedDuplicates) {
  const removed = catalog.get(duplicate);
  const kept = catalog.get(preferred);
  if (!removed || !kept) continue;
  const intersection = audit.pairs.find(pair => [pair.left_id, pair.right_id].includes(duplicate)
    && [pair.left_id, pair.right_id].includes(preferred));
  assert(intersection?.overlap_m2 / removed.place.area >= 0.95 && kept.place.area > removed.place.area,
    `Reviewed duplicate geometry has changed: ${duplicate} / ${preferred}`);
  kept.place.aliases.push(removed.place.name, ...removed.place.aliases);
  catalog.delete(duplicate);
  console.log(`Merged ${duplicate} into ${preferred}: ${reason}`);
}
const places = [...catalog.values()].map(({ place }) => ({
  ...place, aliases: [...new Set(place.aliases)].filter(name => name !== place.name),
}));
const features = [...catalog.values()].map(({ feature }) => feature);
for (const { properties: { id }, geometry } of features) exportBoundary(boundaryOutput, 'theme-parks', id, geometry);
fs.mkdirSync(output, { recursive: true });
fs.writeFileSync(path.join(output, 'index.json'), JSON.stringify(places) + '\n');
fs.writeFileSync(path.join(output, 'boundaries.geojson'), JSON.stringify({
  type: 'FeatureCollection',
  attribution: '© OpenStreetMap contributors',
  license: 'https://www.openstreetmap.org/copyright',
  osmSnapshot: snapshot,
  features,
}) + '\n');
console.log(`Prepared ${places.length} named park boundaries from OSM ${snapshot}, including separate geometry files for the map.`);
