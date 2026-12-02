import { apiFetch, toQuery } from "./client";

/** Multi-leg journey options between two points (GET /api/journey/plan). */
export const planJourney = ({ originLat, originLng, destLat, destLng, sortBy }) =>
  apiFetch(`/api/journey/plan${toQuery({ originLat, originLng, destLat, destLng, sortBy })}`);
