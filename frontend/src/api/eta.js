import { apiFetch, toQuery } from "./client";

/**
 * Traffic-aware minutes from a live bus to a stop, computed by the server (Google with the server key).
 * Resolves to a number, or null when no estimate is available (the app keeps its distance-based one).
 */
export async function getTrafficEta(busId, stopPoint) {
  const res = await apiFetch(
    `/api/eta/traffic${toQuery({ busId, stopLat: stopPoint.latitude, stopLng: stopPoint.longitude })}`
  );
  if (res.status !== 200) return null;
  const data = await res.json();
  const minutes = Number(data?.minutes);
  return Number.isFinite(minutes) && minutes > 0 ? minutes : null;
}
