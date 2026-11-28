export const DOME_AREA = 46_755;
export const MAX_DRAWN_DOMES = 100_000;
export const WORLD_SIZE = 256 * 2 ** 14;
export const REFERENCE_ZOOM = 14;
export const SPRITE = { x: 43, y: 57, width: 235, height: 125, alphaArea: 22_338.196078431374 };

const circumference = 2 * Math.PI * 6_378_137;
const metersPerSpritePixel = Math.sqrt(DOME_AREA / SPRITE.alphaArea);

export const domeHundredths = area => Math.round(area * 100 / DOME_AREA);

// Cutting 25% of the image width would not show 25% of its oval silhouette.
// Integrate alpha along columns and interpolate the last column of each cut.
export function spriteFractionWidths(pixels, width, height) {
  const sums = new Float64Array(width + 1);
  for (let x = 0; x < width; x++) {
    let alpha = 0;
    for (let y = 0; y < height; y++) alpha += pixels[(y * width + x) * 4 + 3];
    sums[x + 1] = sums[x] + alpha;
  }
  let column = 0;
  return Array.from({ length: 101 }, (_, part) => {
    if (part === 0) return 0;
    if (part === 100 || !sums[width]) return width * part / 100;
    const target = sums[width] * part / 100;
    while (sums[column + 1] < target) column++;
    return column + (target - sums[column]) / (sums[column + 1] - sums[column]);
  });
}

export function spriteSize(y) {
  const metersPerMapPixel = circumference / WORLD_SIZE / Math.cosh(Math.PI * (1 - 2 * y / WORLD_SIZE));
  const scale = metersPerSpritePixel / metersPerMapPixel;
  return { width: SPRITE.width * scale, height: SPRITE.height * scale };
}

function signedArea(ring) {
  const [x0, y0] = ring[0];
  let sum = 0;
  for (let i = 1; i < ring.length; i++) {
    const [ax, ay] = ring[i - 1];
    const [bx, by] = ring[i];
    sum += (ax - x0) * (by - y0) - (bx - x0) * (ay - y0);
  }
  return Math.abs(sum) / 2;
}

function ringBounds(ring) {
  const bounds = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of ring) {
    bounds[0] = Math.min(bounds[0], x);
    bounds[1] = Math.min(bounds[1], y);
    bounds[2] = Math.max(bounds[2], x);
    bounds[3] = Math.max(bounds[3], y);
  }
  return bounds;
}

function scanRow(rings, y) {
  const intersections = [];
  for (const ring of rings) {
    for (let i = 1; i < ring.length; i++) {
      const [ax, ay] = ring[i - 1];
      const [bx, by] = ring[i];
      if ((ay > y) === (by > y)) continue;
      intersections.push(ax + (y - ay) * (bx - ax) / (by - ay));
    }
  }
  return intersections.sort((a, b) => a - b);
}

function gridInside(polygons, step, horizontalPhase, verticalPhase) {
  const rowStep = step * 0.68;
  const marks = [];
  for (const { rings, bounds: [, minY, , maxY] } of polygons) {
    const firstRow = Math.ceil((minY - verticalPhase) / rowStep);
    const lastRow = Math.floor((maxY - verticalPhase) / rowStep);
    for (let row = firstRow; row <= lastRow; row++) {
      const y = row * rowStep + verticalPhase;
      const start = horizontalPhase + Math.abs(row % 2) * step / 2;
      const intersections = scanRow(rings, y);
      for (let i = 0; i < intersections.length - 1; i += 2) {
        const firstColumn = Math.ceil((intersections[i] - start) / step);
        const lastColumn = Math.floor((intersections[i + 1] - start) / step);
        for (let col = firstColumn; col <= lastColumn; col++) {
          marks.push([col * step + start, y]);
        }
      }
    }
  }
  return marks;
}

function openGrid(count, [cx, cy]) {
  const { width, height } = spriteSize(cy);
  const dx = width * 0.88;
  const dy = height * 0.88;
  const columns = Math.ceil(Math.sqrt(count * dy / dx * 1.15));
  const rows = Math.ceil(count / columns);
  return Array.from({ length: count }, (_, i) => {
    const row = Math.floor(i / columns);
    const inRow = Math.min(columns, count - row * columns);
    return [cx + (i % columns - (inRow - 1) / 2 + (row % 2 ? 0.25 : -0.25)) * dx, cy + (row - (rows - 1) / 2) * dy];
  });
}

// Centers are sampled inside the boundary, with no inset. The artwork is
// allowed to cross the edge. Count and sprite size are independent of packing.
export function placeDomes(polygons, center, count, boundaryArea) {
  if (!count) return [];
  if (!polygons.length || count * DOME_AREA > boundaryArea * 1.16) return openGrid(count, center);

  const [cx, cy] = center;
  const angle = 10 * Math.PI / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const toGrid = ([x, y]) => [(x - cx) * cos - (y - cy) * sin, (x - cx) * sin + (y - cy) * cos];
  const fromGrid = ([x, y]) => [cx + x * cos + y * sin, cy - x * sin + y * cos];
  const regions = polygons.map(polygon => {
    const rings = polygon.map(ring => ring.map(toGrid));
    const area = signedArea(rings[0]) - rings.slice(1).reduce((sum, ring) => sum + signedArea(ring), 0);
    return { rings, area, bounds: ringBounds(rings[0]) };
  });
  const area = regions.reduce((sum, region) => sum + region.area, 0);
  if (area <= 0) return openGrid(count, center);

  let step = Math.sqrt(area / (count * 0.68));
  for (let attempt = 0; attempt < 8; attempt++, step *= 0.90) {
    let best;
    const phases = count > 4000 ? [0.15] : [0, 0.25, 0.5, 0.75];
    for (const x of phases) {
      for (const y of phases) {
        const marks = gridInside(regions, step, x * step, y * step * 0.68);
        if (marks.length >= count && (!best || marks.length < best.length)) best = marks;
        if (best?.length === count) return best.map(fromGrid).sort((a, b) => a[1] - b[1]);
      }
    }
    if (best) {
      const stride = best.length / count;
      return Array.from({ length: count }, (_, index) => fromGrid(best[Math.floor((index + 0.5) * stride)]))
        .sort((a, b) => a[1] - b[1]);
    }
  }
  return openGrid(count, center);
}
