import { loadGoogleMaps } from "./loadGoogleMaps";

/**
 * Compute road route geometry using Google Routes API.
 * @param {Array<{latitude: number, longitude: number, name?: string}>} stopCoords
 * @returns {Promise<{
 *   path: Array<{latitude: number, longitude: number}>,
 *   stopMarkers: Array<{lat: number, lng: number, name: string, type: string}>,
 *   distanceKm: string,
 *   durationText: string,
 *   distanceMeters: number,
 *   durationMillis: number
 * }>}
 */
export async function computeRoadRoute(stopCoords) {
  if (!stopCoords || stopCoords.length < 2) {
    throw new Error("At least 2 stop coordinates are required.");
  }

  const validStops = stopCoords.filter((stop) => {
    if (!stop) return false;
    const lat = Number(stop.latitude);
    const lng = Number(stop.longitude);
    return (
      Number.isFinite(lat) && Number.isFinite(lng) && !(lat === 0 && lng === 0)
    );
  });

  if (validStops.length < 2) {
    throw new Error("At least 2 valid stop coordinates are required.");
  }

  const stopMarkers = validStops.map((stop, index) => ({
    lat: Number(stop.latitude),
    lng: Number(stop.longitude),
    name: stop.name || stop.placeName || stop.cityName || `Stop ${index + 1}`,
    type:
      index === 0
        ? "origin"
        : index === validStops.length - 1
        ? "destination"
        : "intermediate",
  }));

  const googleMaps = await loadGoogleMaps();
  const [{ Route: GoogleRoute }] = await Promise.all([
    googleMaps.importLibrary("routes"),
    googleMaps.importLibrary("geometry").catch(() => {}),
  ]);

  const origin = {
    lat: Number(validStops[0].latitude),
    lng: Number(validStops[0].longitude),
  };

  const lastStop = validStops[validStops.length - 1];
  const destination = {
    lat: Number(lastStop.latitude),
    lng: Number(lastStop.longitude),
  };

  const intermediates = validStops.slice(1, -1).map((stop) => ({
    location: {
      lat: Number(stop.latitude),
      lng: Number(stop.longitude),
    },
    via: true,
  }));

  const result = await GoogleRoute.computeRoutes({
    origin,
    destination,
    intermediates,
    travelMode: "DRIVING",
    routingPreference: "TRAFFIC_UNAWARE", // <--- ADD THIS LINE
    fields: ["path", "distanceMeters", "durationMillis"],
    polylineQuality: "HIGH_QUALITY",
    optimizeWaypointOrder: false,
  });

  if (!result.routes || result.routes.length === 0) {
    throw new Error("Google Routes returned no route.");
  }

  const route = result.routes[0];

  const roadPath = (route.path || [])
    .map((point) => ({
      latitude:
        typeof point.lat === "function" ? point.lat() : Number(point.lat),
      longitude:
        typeof point.lng === "function" ? point.lng() : Number(point.lng),
    }))
    .filter(
      (point) =>
        Number.isFinite(point.latitude) && Number.isFinite(point.longitude)
    );

  if (roadPath.length < 2) {
    throw new Error("Google Routes returned an empty road path.");
  }

  // Generate encoded polyline string (reducing 600KB down to ~2KB)
  let encodedPolyline = null;
  try {
    if (window.google?.maps?.geometry?.encoding) {
      const latLngs = roadPath.map(
        (p) => new window.google.maps.LatLng(p.latitude, p.longitude)
      );
      encodedPolyline =
        window.google.maps.geometry.encoding.encodePath(latLngs);
    }
  } catch (e) {
    console.warn("Google geometry.encoding failed, using fallback encoder:", e);
  }

  if (!encodedPolyline) {
    encodedPolyline = encodePolyline(roadPath);
  }

  const totalMeters = Number(route.distanceMeters || 0);
  const distanceKm = `${(totalMeters / 1000).toFixed(1)} km`;

  const totalSeconds = Math.round(Number(route.durationMillis || 0) / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.round((totalSeconds % 3600) / 60);
  const durationText = hours > 0 ? `${hours}h ${minutes}m` : `${minutes} mins`;

  return {
    path: roadPath,
    encodedPolyline,
    stopMarkers,
    distanceKm,
    durationText,
    distanceMeters: totalMeters,
    durationMillis: Number(route.durationMillis || 0),
  };
}

/**
 * Road route from the public OSRM server, called from the browser.
 * Fallback for when Google Routes is unavailable (e.g. daily quota exhausted).
 * OSRM's "polyline" geometry uses the same precision-5 encoding as Google.
 *
 * @param {Array<{latitude: number, longitude: number}>} stopCoords
 * @returns {Promise<{path, encodedPolyline, distanceMeters, durationMillis}>}
 */
export async function computeOsrmRoute(stopCoords) {
  const valid = (stopCoords || []).filter((s) => {
    const lat = Number(s?.latitude);
    const lng = Number(s?.longitude);
    return Number.isFinite(lat) && Number.isFinite(lng) && !(lat === 0 && lng === 0);
  });
  if (valid.length < 2) throw new Error("At least 2 valid stop coordinates are required.");

  const coords = valid.map((s) => `${Number(s.longitude)},${Number(s.latitude)}`).join(";");
  const url = `https://router.project-osrm.org/route/v1/driving/${coords}?overview=full&geometries=polyline`;
  const resp = await fetch(url);
  if (!resp.ok) throw new Error(`OSRM returned ${resp.status}`);
  const data = await resp.json();
  const route = data?.routes?.[0];
  if (data?.code !== "Ok" || !route?.geometry) throw new Error(`OSRM returned no route (${data?.code})`);

  const path = decodePolyline(route.geometry);
  if (path.length < 2) throw new Error("OSRM returned an empty road path.");
  return {
    path,
    encodedPolyline: route.geometry,
    distanceMeters: Math.round(Number(route.distance) || 0),
    durationMillis: Math.round((Number(route.duration) || 0) * 1000),
  };
}

/**
 * Encodes an array of {latitude, longitude} into Google's Encoded Polyline algorithm string.
 * Standalone implementation: zero external dependencies.
 * @param {Array<{latitude: number, longitude: number}>} points
 * @returns {string}
 */
export function encodePolyline(points) {
  if (!points || !points.length) return "";

  function encodeSignedNumber(num) {
    let sgn_num = num << 1;
    if (num < 0) {
      sgn_num = ~sgn_num;
    }
    return encodeNumber(sgn_num);
  }

  function encodeNumber(num) {
    let encodeString = "";
    while (num >= 0x20) {
      encodeString += String.fromCharCode((0x20 | (num & 0x1f)) + 63);
      num >>= 5;
    }
    encodeString += String.fromCharCode(num + 63);
    return encodeString;
  }

  let encoded = "";
  let prevLat = 0;
  let prevLng = 0;

  for (let i = 0; i < points.length; i++) {
    const lat = Math.round(points[i].latitude * 1e5);
    const lng = Math.round(points[i].longitude * 1e5);

    encoded += encodeSignedNumber(lat - prevLat);
    encoded += encodeSignedNumber(lng - prevLng);

    prevLat = lat;
    prevLng = lng;
  }

  return encoded;
}

/**
 * Decodes Google's Encoded Polyline string into an array of {latitude, longitude}.
 * Standalone algorithm: Works with zero dependencies even before Google Maps loads.
 * @param {string} encoded
 * @returns {Array<{latitude: number, longitude: number}>}
 */
export function decodePolyline(encoded) {
  if (!encoded || typeof encoded !== "string") return [];

  const points = [];
  let index = 0;
  const len = encoded.length;
  let lat = 0;
  let lng = 0;

  while (index < len) {
    let b;
    let shift = 0;
    let result = 0;
    do {
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    const dlat = (result & 1) !== 0 ? ~(result >> 1) : result >> 1;
    lat += dlat;

    shift = 0;
    result = 0;
    do {
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    const dlng = (result & 1) !== 0 ? ~(result >> 1) : result >> 1;
    lng += dlng;

    points.push({
      latitude: lat * 1e-5,
      longitude: lng * 1e-5,
    });
  }

  return points;
}
