// Where a live bus is relative to a passenger's stop, measured along the bus's own route.
// The route path is ordered in the direction of travel, so "distance left" is the
// cumulative path distance at the stop minus the cumulative distance at the bus.

import { decodePolyline } from "@/lib/routeDirections";

export function haversineDistanceMeters(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const toRadians = (degrees) => (degrees * Math.PI) / 180;
  const dLat = toRadians(lat2 - lat1);
  const dLng = toRadians(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(lat1)) * Math.cos(toRadians(lat2)) * Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

// Tunables
export const SOON_MINUTES = 5; // warn when the bus is this close in time
const STOP_TOLERANCE_M = 60; // GPS jitter allowance around the stop
const PASSENGER_ROUTE_LIMIT_M = 1000; // same limit as the "far from this route" warning
const BUS_ROUTE_LIMIT_M = 300; // beyond this the bus position on the route is unclear
export const DEFAULT_SPEED_KMH = 20; // typical city bus average when live speed is unusable
const MIN_SPEED_KMH = 12;
const MAX_SPEED_KMH = 50;

function toPoint(p) {
  const latitude = Number(p?.latitude ?? p?.lat);
  const longitude = Number(p?.longitude ?? p?.lng);
  return Number.isFinite(latitude) && Number.isFinite(longitude) ? { latitude, longitude } : null;
}

function isValidCoord(lat, lng) {
  return Number.isFinite(lat) && Number.isFinite(lng) && !(lat === 0 && lng === 0);
}

/** Direction the bus is (or will next be) travelling, matching the selected-route logic. */
export function getActiveDirection(bus) {
  const isLiveBus = bus.active !== false && bus.isLive !== false;
  return isLiveBus
    ? bus.travelDirection || "FORWARD"
    : bus.nextTripDirection || bus.travelDirection || "FORWARD";
}

const pathCache = new Map();

/** Decoded route path in travel order with cumulative distances, or null. Cached. */
export function getBusPath(bus) {
  const poly = typeof bus?.routePolyline === "string" ? bus.routePolyline.trim() : "";
  if (!poly) return null;

  const direction = getActiveDirection(bus);
  const ranges = Array.isArray(bus.noStopRanges) ? bus.noStopRanges : [];
  const key = `${bus.id}|${direction}|${poly.length}|${poly.slice(0, 32)}|${poly.slice(-32)}|${JSON.stringify(ranges)}|${bus.noStopPathPoints}`;
  if (pathCache.has(key)) return pathCache.get(key);

  let raw = [];
  try {
    raw = poly.startsWith("[") && poly.endsWith("]") ? JSON.parse(poly) : decodePolyline(poly);
  } catch {
    raw = [];
  }

  let points = (Array.isArray(raw) ? raw : []).map(toPoint).filter(Boolean);

  // Where the bus cannot stop (expressways), as flags in stored order. The backend sends inclusive
  // index ranges into the same stored polyline; ignore them if our decode has a different length.
  let noStop = new Array(points.length).fill(false);
  if (ranges.length > 0 && Number(bus.noStopPathPoints) === points.length) {
    for (const [start, end] of ranges) {
      for (let i = Math.max(0, start); i <= Math.min(points.length - 1, end); i++) noStop[i] = true;
    }
  }

  if (direction === "REVERSE") {
    points = points.reverse();
    noStop = noStop.reverse();
  }

  let result = null;
  if (points.length >= 2) {
    const cumulative = [0];
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1];
      const b = points[i];
      cumulative.push(cumulative[i - 1] + haversineDistanceMeters(a.latitude, a.longitude, b.latitude, b.longitude));
    }
    result = { points, cumulative, noStop };
  }

  pathCache.set(key, result);
  return result;
}

/** Nearest path vertex to a coordinate. */
export function nearestOnPath(points, lat, lng) {
  let index = -1;
  let distanceMeters = Infinity;
  for (let i = 0; i < points.length; i++) {
    const d = haversineDistanceMeters(lat, lng, points[i].latitude, points[i].longitude);
    if (d < distanceMeters) {
      distanceMeters = d;
      index = i;
    }
  }
  return { index, distanceMeters };
}

export function busSpeedKmh(bus) {
  const speed = Number(bus.speed);
  if (Number.isFinite(speed) && speed > 8) {
    return Math.min(MAX_SPEED_KMH, Math.max(MIN_SPEED_KMH, speed));
  }
  return DEFAULT_SPEED_KMH;
}

/**
 * Status of a bus relative to the passenger's stop.
 * status: no-location | not-live | no-route | not-on-route | no-stop-here | off-route | passed | arriving | soon | approaching
 */
export function getBusProgress(bus, passengerLocation) {
  const empty = { status: "no-location", remainingMeters: null, etaMinutes: null };
  if (!bus) return empty;

  const pLat = Number(passengerLocation?.latitude);
  const pLng = Number(passengerLocation?.longitude);
  if (!passengerLocation || !isValidCoord(pLat, pLng)) return empty;

  const bLat = Number(bus.latitude);
  const bLng = Number(bus.longitude);
  const isLive = bus.active !== false && bus.isLive !== false && isValidCoord(bLat, bLng);

  const path = getBusPath(bus);
  if (!path) return { ...empty, status: isLive ? "no-route" : "not-live" };

  const stop = nearestOnPath(path.points, pLat, pLng);
  if (stop.distanceMeters > PASSENGER_ROUTE_LIMIT_M) {
    return { ...empty, status: "not-on-route" };
  }

  // The nearest part of the route is an expressway section where the bus does not stop.
  if (path.noStop[stop.index]) {
    return { ...empty, status: "no-stop-here" };
  }

  if (!isLive) return { ...empty, status: "not-live" };

  const busAt = nearestOnPath(path.points, bLat, bLng);
  if (busAt.distanceMeters > BUS_ROUTE_LIMIT_M) {
    return { ...empty, status: "off-route" };
  }

  const delta = path.cumulative[stop.index] - path.cumulative[busAt.index];
  const stopPoint = path.points[stop.index];

  if (delta < -STOP_TOLERANCE_M) {
    return { status: "passed", remainingMeters: null, etaMinutes: null, passedByMeters: -delta };
  }

  const remainingMeters = Math.max(0, delta);
  if (remainingMeters <= STOP_TOLERANCE_M) {
    return { status: "arriving", remainingMeters, etaMinutes: 0, stopPoint };
  }

  const etaMinutes = Math.max(1, Math.round(remainingMeters / ((busSpeedKmh(bus) * 1000) / 60)));
  return {
    status: etaMinutes <= SOON_MINUTES ? "soon" : "approaching",
    remainingMeters,
    etaMinutes,
    stopPoint,
    source: "distance",
  };
}

/**
 * Replace a distance-based ETA with a traffic-aware one from Google, scaled by how far the
 * bus has moved since the request so the countdown keeps moving between requests.
 * trafficEta: { minutes, remainingMetersAtRequest }
 */
export function withTrafficEta(progress, trafficEta) {
  if (!progress || !trafficEta) return progress;
  if (progress.status !== "approaching" && progress.status !== "soon") return progress;

  const ratio =
    trafficEta.remainingMetersAtRequest > 0
      ? Math.min(1.5, progress.remainingMeters / trafficEta.remainingMetersAtRequest)
      : 1;
  const etaMinutes = Math.max(1, Math.round(trafficEta.minutes * ratio));

  return {
    ...progress,
    etaMinutes,
    status: etaMinutes <= SOON_MINUTES ? "soon" : "approaching",
    source: "traffic",
  };
}

export function formatMeters(meters) {
  if (!Number.isFinite(meters)) return "—";
  return meters >= 1000 ? `${(meters / 1000).toFixed(1)} km` : `${Math.round(meters)} m`;
}

const SORT_RANK = {
  arriving: 0,
  soon: 1,
  approaching: 2,
  "off-route": 3,
  "no-route": 3,
  "not-live": 4,
  "no-location": 4,
  "not-on-route": 5,
  "no-stop-here": 5,
  passed: 6,
};

export function compareByProgress(a, b) {
  const ra = SORT_RANK[a.progress?.status] ?? 4;
  const rb = SORT_RANK[b.progress?.status] ?? 4;
  if (ra !== rb) return ra - rb;
  return (a.progress?.etaMinutes ?? Infinity) - (b.progress?.etaMinutes ?? Infinity);
}
