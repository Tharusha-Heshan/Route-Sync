import * as h3 from "h3-js";

/**
 * Given a list of points (either stop coordinates or detailed road polyline points),
 * compute unique H3 hexagon indices covering the points at the given resolution.
 *
 * @param {Array<{latitude: number, longitude: number}|{lat: number, lng: number}>} points
 * @param {number} resolution - H3 resolution (default 9, ~175m edge)
 * @returns {string[]} Array of unique H3 hexagon cell IDs
 */
export function computeH3CellsForPath(points, resolution = 9) {
  if (!points || !Array.isArray(points) || points.length === 0) {
    return [];
  }

  const cellSet = new Set();

  for (const pt of points) {
    if (!pt) continue;
    const lat = Number(typeof pt.lat === "function" ? pt.lat() : pt.latitude ?? pt.lat);
    const lng = Number(typeof pt.lng === "function" ? pt.lng() : pt.longitude ?? pt.lng);

    if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) {
      continue;
    }

    try {
      const cell = h3.latLngToCell(lat, lng, resolution);
      cellSet.add(cell);
    } catch (e) {
      // Ignore out of bound coords if any
    }
  }

  return Array.from(cellSet);
}

/**
 * Given a base set of H3 cells (distance = 0), computes:
 * - dist0Cells: the original route cells
 * - dist1Cells: immediate neighbor cells (ring 1) excluding dist0
 * - dist2Cells: secondary neighbor cells (ring 2) excluding dist0 and dist1
 *
 * @param {string[]} baseCells
 * @returns {{ dist0: string[], dist1: string[], dist2: string[] }}
 */
export function computeMultiLevelH3Layers(baseCells) {
  if (!baseCells || baseCells.length === 0) {
    return { dist0: [], dist1: [], dist2: [] };
  }

  const dist0Set = new Set(baseCells);
  const dist1Set = new Set();
  const dist2Set = new Set();

  for (const cell of baseCells) {
    try {
      // gridDiskDistances returns [ [dist0Cells], [dist1Cells], [dist2Cells] ]
      const [r0, r1, r2] = h3.gridDiskDistances(cell, 2);

      if (r1) {
        for (const c of r1) {
          if (!dist0Set.has(c)) {
            dist1Set.add(c);
          }
        }
      }

      if (r2) {
        for (const c of r2) {
          if (!dist0Set.has(c) && !dist1Set.has(c)) {
            dist2Set.add(c);
          }
        }
      }
    } catch (e) {
      // Ignore invalid cells
    }
  }

  // Ensure strict exclusion
  for (const c of dist0Set) {
    dist1Set.delete(c);
    dist2Set.delete(c);
  }
  for (const c of dist1Set) {
    dist2Set.delete(c);
  }

  return {
    dist0: Array.from(dist0Set),
    dist1: Array.from(dist1Set),
    dist2: Array.from(dist2Set),
  };
}

/**
 * Convert an H3 cell ID to a list of {lat, lng} vertices suitable for Google Maps Polygon paths.
 *
 * @param {string} cellId
 * @returns {Array<{lat: number, lng: number}>}
 */
export function getHexagonPolygonCoordinates(cellId) {
  try {
    const boundary = h3.cellToBoundary(cellId);
    // h3.cellToBoundary returns [[lat, lng], [lat, lng], ...]
    return boundary.map(([lat, lng]) => ({ lat, lng }));
  } catch (err) {
    console.error("Failed to get boundary for H3 cell:", cellId, err);
    return [];
  }
}
