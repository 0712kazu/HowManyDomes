const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

// The source HTML contains the January 2025 area table. The N03 directory
// contains the simplified administrative boundaries and their municipal codes.
const [legacyHtml, boundaryDirectory, outputDirectory] = process.argv.slice(2);
const legacySource = fs.readFileSync(legacyHtml, 'utf8');
const rawAreas = legacySource.match(/const locations = (\[[^\n]+\]);/)[1];
const areaRows = JSON.parse(rawAreas.replaceAll("'", '"'));
const index = JSON.parse(fs.readFileSync(path.join(boundaryDirectory, 'index.json')));
const normalize = name => name.normalize('NFKC').replace(/[()\s]/g, '').replace(/[ヶケが]/g, 'ケ').replace(/[ヵカ]/g, 'カ');
const key = (prefecture, name) => prefecture + normalize(name);
const areas = new Map(areaRows.map(row => [key(row['都道府県'], row['市区町村']), row['面積（平方メートル）']]));
const municipalities = index.municipalities.map(({ code, prefCode, prefecture, name, sourceYear }) => {
  const area = areas.get(key(prefecture, name));
  assert(Number.isFinite(area) && area > 0, `Missing area: ${prefecture} ${name}`);
  return { code, prefCode, prefecture, name, area, sourceYear };
});
assert.equal(new Set(municipalities.map(item => item.code)).size, municipalities.length);
fs.mkdirSync(outputDirectory, { recursive: true });
for (const pref of index.prefectures) {
  const filename = pref.code + '.geojson';
  const boundaries = JSON.parse(fs.readFileSync(path.join(boundaryDirectory, filename)));
  const codes = new Set(boundaries.features.map(feature => feature.properties.code));
  for (const item of municipalities.filter(item => item.prefCode === pref.code)) {
    assert(codes.has(item.code), `Missing boundary: ${item.code}`);
  }
  fs.writeFileSync(path.join(outputDirectory, filename), JSON.stringify(boundaries) + '\n');
}
fs.writeFileSync(path.join(outputDirectory, 'municipalities.json'), JSON.stringify(municipalities) + '\n');
console.log(`Prepared ${municipalities.length} municipalities across ${index.prefectures.length} prefectures.`);
