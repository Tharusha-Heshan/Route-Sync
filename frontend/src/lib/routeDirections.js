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
    return Number.isFinite(lat) && Number.isFinite(lng) && !(lat === 0 && lng === 0);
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
  const { Route: GoogleRoute } = await googleMaps.importLibrary("routes");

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
      latitude: typeof point.lat === "function" ? point.lat() : Number(point.lat),
      longitude: typeof point.lng === "function" ? point.lng() : Number(point.lng),
    }))
    .filter((point) => Number.isFinite(point.latitude) && Number.isFinite(point.longitude));

  if (roadPath.length < 2) {
    throw new Error("Google Routes returned an empty road path.");
  }

  const totalMeters = Number(route.distanceMeters || 0);
  const distanceKm = `${(totalMeters / 1000).toFixed(1)} km`;

  const totalSeconds = Math.round(Number(route.durationMillis || 0) / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.round((totalSeconds % 3600) / 60);
  const durationText = hours > 0 ? `${hours}h ${minutes}m` : `${minutes} mins`;

  return {
    path: roadPath,
    stopMarkers,
    distanceKm,
    durationText,
    distanceMeters: totalMeters,
    durationMillis: Number(route.durationMillis || 0),
  };
}
