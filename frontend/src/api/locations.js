import { apiFetch, toQuery } from "./client";

/** Place search through the backend (Nominatim). */
export const searchLocations = (query) => apiFetch(`/api/locations/search${toQuery({ query })}`);

/** Address for a coordinate. */
export const reverseLocation = (lat, lng) => apiFetch(`/api/locations/reverse${toQuery({ lat, lng })}`);
