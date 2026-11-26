const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ogr = (tool, args) => execFileSync(tool, args, {
  encoding: 'utf8', maxBuffer: 32 * 1024 * 1024,
  env: { ...process.env, GDAL_PAM_ENABLED: 'NO' },
});

// Use the published administrative polygons, not guesses from names or addresses.
function inspectThemeParks(source, data) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'how-many-domes-parks-'));
  try {
    const municipalities = JSON.parse(fs.readFileSync(path.join(data, 'municipalities.json')));
    const codes = new Set(municipalities.map(item => item.code));
    const prefectures = new Set(municipalities.map(item => item.prefCode));
    const features = [];
    for (const pref of prefectures) {
      const collection = JSON.parse(fs.readFileSync(path.join(data, pref + '.geojson')));
      features.push(...collection.features.filter(({ properties }) => codes.has(properties.code)));
    }
    const merged = path.join(directory, 'municipalities.geojson');
    const db = path.join(directory, 'audit.gpkg');
    fs.writeFileSync(merged, JSON.stringify({ type: 'FeatureCollection', features }));
    ogr('ogr2ogr', ['-f', 'GPKG', '-nln', 'municipalities', '-nlt', 'MULTIPOLYGON', '-makevalid',
      '-select', 'code', db, merged]);
    ogr('ogr2ogr', ['-update', '-nln', 'parks', '-lco', 'GEOMETRY_NAME=geom',
      db, source, 'park_boundaries']);

    const select = sql => JSON.parse(ogr('ogrinfo', ['-ro', '-json', '-features', '-dialect', 'SQLite', '-sql', sql, db]))
      .layers[0].features.map(feature => feature.properties);
    const overlaps = select(`
      SELECT p.osm_ref AS id, m.code,
             ST_Area(ST_Intersection(p.geom, m.geom), 1) AS overlap_m2
      FROM parks p
      JOIN rtree_municipalities_geom box ON box.minx <= ST_MaxX(p.geom) AND box.maxx >= ST_MinX(p.geom)
                                      AND box.miny <= ST_MaxY(p.geom) AND box.maxy >= ST_MinY(p.geom)
      JOIN municipalities m ON m.fid = box.id
      WHERE ST_Intersects(p.geom, m.geom) = 1
      ORDER BY id, overlap_m2 DESC`);
    const pairs = select(`
      WITH intersections AS (
        SELECT a.osm_ref AS left_id, b.osm_ref AS right_id, a.name AS left_name, b.name AS right_name,
               a.area_m2 AS left_area, b.area_m2 AS right_area,
               ST_Area(ST_Intersection(a.geom, b.geom), 1) AS overlap_m2
        FROM parks a
        JOIN rtree_parks_geom box ON box.id > a.fid
                                AND box.minx <= ST_MaxX(a.geom) AND box.maxx >= ST_MinX(a.geom)
                                AND box.miny <= ST_MaxY(a.geom) AND box.maxy >= ST_MinY(a.geom)
        JOIN parks b ON b.fid = box.id
        WHERE ST_Intersects(a.geom, b.geom) = 1 AND a.name IS NOT NULL AND b.name IS NOT NULL
      )
      SELECT * FROM intersections WHERE overlap_m2 >= 0.5 * MIN(left_area, right_area)
      ORDER BY left_id, right_id`);
    const missing = select(`
      SELECT p.osm_ref AS id, p.name, ST_X(ST_PointOnSurface(p.geom)) AS lon, ST_Y(ST_PointOnSurface(p.geom)) AS lat
      FROM parks p WHERE p.name IS NOT NULL`).filter(({ id }) => !overlaps.some(row => row.id === id && row.overlap_m2 > 0));
    return { municipalities, overlaps, pairs, missing };
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
}

if (require.main === module) {
  const [source, data, output] = process.argv.slice(2);
  fs.writeFileSync(output, JSON.stringify(inspectThemeParks(source, data), null, 2));
}

module.exports = { inspectThemeParks, ogr };
