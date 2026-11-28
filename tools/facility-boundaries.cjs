const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

function exportBoundary(output, group, id, geometry) {
  const match = /^(way|relation)\/([1-9]\d*)$/.exec(id);
  assert(match && ['Polygon', 'MultiPolygon'].includes(geometry?.type), id);
  const [, type, number] = match;
  const directory = path.join(output, 'geometry', group, type, number.slice(-2));
  fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(path.join(directory, number + '.geojson'), JSON.stringify({
    type: 'Feature', properties: { id }, geometry,
  }) + '\n');
}

module.exports = { exportBoundary };
