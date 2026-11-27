const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const [source, themeBoundaryFile, output] = process.argv.slice(2);
const ogr = (tool, args) => execFileSync(tool, args, {
  encoding: 'utf8', maxBuffer: 128 * 1024 * 1024,
  env: { ...process.env, GDAL_PAM_ENABLED: 'NO' },
});
const metadata = JSON.parse(ogr('ogrinfo', ['-ro', '-json', '-so', source])).metadata[''];
const snapshot = metadata.OSM_SNAPSHOT_UTC;
assert(snapshot, 'GeoPackage does not specify its OSM snapshot');
const locationRows = JSON.parse(ogr('ogrinfo', [
  '-ro', '-json', '-features', '-sql',
  'SELECT osm_ref, admin_code, prefecture, municipality, ward FROM facility_admin WHERE admin_rank = 1 OR overlap_ratio >= 0.05 ORDER BY osm_ref, admin_rank',
  source,
])).layers[0].features;
const categories = JSON.parse(ogr('ogrinfo', ['-ro', '-json', '-features', source, 'category_summary']))
  .layers[0].features.map(({ properties }) => [properties.category, properties.category_ja]);
const locations = {};
const locationsByFacility = new Map();
for (const { properties: row } of locationRows) {
  const { osm_ref: id, admin_code: code, prefecture, municipality, ward } = row;
  assert(/^\d{5}$/.test(code), id);
  locations[code] = { prefCode: code.slice(0, 2), prefecture, municipality, ...(ward ? { ward } : {}) };
  if (!locationsByFacility.has(id)) locationsByFacility.set(id, []);
  locationsByFacility.get(id).push(code);
}
const extraction = JSON.parse(ogr('ogr2ogr', [
  '-f', 'GeoJSON', '-lco', 'RFC7946=YES', '-lco', 'COORDINATE_PRECISION=7',
  '-select', 'osm_ref,name,category,area_m2,review_flags,tags_json',
  '/vsistdout/', source, 'facilities',
]));
const flagged = new Set(['near_identical', 'possible_duplicate', 'similar_boundary', 'near_same_identity']);
const tagsForAliases = ['name', 'name:ja', 'name:ja-Hira', 'name:ja-Latn', 'name:en', 'alt_name',
  'alt_name:ja', 'alt_name:en', 'short_name', 'official_name', 'loc_name', 'iata', 'icao'];

function exportBoundary(group, id, geometry) {
  const match = /^(way|relation)\/([1-9]\d*)$/.exec(id);
  assert(match && ['Polygon', 'MultiPolygon'].includes(geometry.type), id);
  const [, type, number] = match;
  const directory = path.join(output, 'geometry', group, type, number.slice(-2));
  fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(path.join(directory, number + '.geojson'), JSON.stringify({
    type: 'Feature', properties: { id }, geometry,
  }) + '\n');
}

const facilities = extraction.features.map(({ properties: row, geometry }) => {
  const { osm_ref: id, name, category, area_m2: area } = row;
  const locationIds = locationsByFacility.get(id);
  assert(name && area >= 10000 && locationIds?.length, id);
  const tags = typeof row.tags_json === 'string' ? JSON.parse(row.tags_json) : row.tags_json;
  const aliases = [...new Set(tagsForAliases.flatMap(key => (tags[key] || '').split(';'))
    .map(text => text.trim()).filter(text => text && text !== name))];
  const review = (row.review_flags ?? '').split(';').some(flag => flagged.has(flag));
  exportBoundary('facilities', id, geometry);
  return { id, name, category, area, locationIds, ...(aliases.length ? { aliases } : {}), ...(review ? { review } : {}) };
});
assert.equal(new Set(facilities.map(item => item.id)).size, facilities.length);
const themeParks = JSON.parse(fs.readFileSync(themeBoundaryFile, 'utf8')).features;
for (const { properties: { id }, geometry } of themeParks) exportBoundary('theme-parks', id, geometry);
fs.writeFileSync(path.join(output, 'index.json'), JSON.stringify({
  snapshot, attribution: '© OpenStreetMap contributors', license: 'https://www.openstreetmap.org/copyright',
  categories, locations, facilities,
}) + '\n');
console.log(`Prepared ${facilities.length} facilities, including ${facilities.filter(item => item.review).length} boundary-review candidates.`);
console.log(`Wrote separate geometry files for ${themeParks.length} existing theme parks.`);
