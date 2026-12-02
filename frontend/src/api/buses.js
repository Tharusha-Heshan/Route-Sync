import { apiFetch, toQuery } from "./client";

// ---- Passenger (public) ----

export const getOriginCities = () => apiFetch("/api/buses/origins");

export const getDestinationCities = () => apiFetch("/api/buses/destinations");

export const searchBuses = (origin, destination) =>
  apiFetch(`/api/buses/search${toQuery({ origin, destination })}`);

// ---- Owner (need the signed-in Firebase user) ----

export const getMyBus = (user) => apiFetch("/api/buses/my-bus", { user });

export const registerBus = (user, payload) =>
  apiFetch("/api/buses/register", { method: "POST", user, body: payload });

/** Road path for the form's stops, computed by the server: { encodedPolyline, distanceMeters, durationSeconds, h3Cells }. */
export const previewBusRoute = (user, stops) =>
  apiFetch("/api/buses/route-preview", { method: "POST", user, body: stops });

export const updateBusRoute = (user, busId, payload) =>
  apiFetch(`/api/buses/${busId}/route`, { method: "PUT", user, body: payload });

export const setBusActive = (user, busId, active) =>
  apiFetch(`/api/buses/${busId}/toggle-active`, { method: "PUT", user, body: { active } });

export const setBusDirection = (user, busId, direction) =>
  apiFetch(`/api/buses/${busId}/direction`, { method: "PUT", user, body: { direction } });

export const setNextTrip = (user, busId, nextDepartureTime, nextTripDirection) =>
  apiFetch(`/api/buses/${busId}/next-trip`, {
    method: "PUT",
    user,
    body: { nextDepartureTime, nextTripDirection },
  });

export const postBusLocation = (user, busId, location) =>
  apiFetch(`/api/buses/${busId}/location`, { method: "POST", user, body: location });

export const deleteBus = (user, busId) => apiFetch(`/api/buses/${busId}`, { method: "DELETE", user });
