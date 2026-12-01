// Fetches Sri Lanka's expressways (OSM highway=motorway / motorway_link) from the public
// Overpass API and writes src/main/resources/expressways.json for ExpresswayIndex.
// Re-run when new expressway sections open:  node scripts/fetch-expressways.mjs
// Data © OpenStreetMap contributors, available under the ODbL.

import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const BBOX = "5.85,79.5,9.9,81.95"; // south,west,north,east (Sri Lanka)
const QUERY = `[out:json][timeout:120];
(
  way["highway"="motorway"](${BBOX});
  way["highway"="motorway_link"](${BBOX});
);
out tags geom;`;

const ENDPOINTS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
];

async function fetchOverpass() {
  let lastError;
  for (const url of ENDPOINTS) {
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": "bus-tracker-expressway-fetch/1.0" },
        body: "data=" + encodeURIComponent(QUERY),
      });
      if (!res.ok) throw new Error(`${url} -> HTTP ${res.status}`);
      return await res.json();
    } catch (err) {
      lastError = err;
      console.warn(`Overpass endpoint failed: ${err.message}`);
    }
  }
  throw lastError;
}

const round = (n) => Math.round(n * 1e6) / 1e6;

const data = await fetchOverpass();
const ways = (data.elements || [])
  .filter((el) => el.type === "way" && Array.isArray(el.geometry) && el.geometry.length >= 2)
  .map((el) => ({
    id: el.id,
    ref: el.tags?.ref || null,
    name: el.tags?.name || null,
    link: el.tags?.highway === "motorway_link",
    coords: el.geometry.map((p) => [round(p.lat), round(p.lon)]),
  }));

const out = {
  source: "OpenStreetMap via Overpass API (highway=motorway, highway=motorway_link)",
  license: "ODbL 1.0, © OpenStreetMap contributors",
  bbox: BBOX,
  fetchedAt: new Date().toISOString(),
  ways,
};

const target = join(dirname(fileURLToPath(import.meta.url)), "..", "src", "main", "resources", "expressways.json");
writeFileSync(target, JSON.stringify(out));
const refs = [...new Set(ways.map((w) => w.ref).filter(Boolean))].sort();
console.log(`Wrote ${ways.length} ways (${ways.filter((w) => w.link).length} ramps) to ${target}`);
console.log(`Refs: ${refs.join(", ")}`);
