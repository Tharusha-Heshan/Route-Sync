import { apiFetch } from "./client";

// Dev-only Mock Bus Studio API (/api/dev/mock-buses, no auth).
const BASE = "/api/dev/mock-buses";

export const listMockBuses = () => apiFetch(BASE);

export const previewMockRoute = (payload) => apiFetch(`${BASE}/route-preview`, { method: "POST", body: payload });

/** Creates a mock bus, or updates it when busId is given. */
export const saveMockBus = (busId, payload) =>
  busId
    ? apiFetch(`${BASE}/${busId}`, { method: "PUT", body: payload })
    : apiFetch(BASE, { method: "POST", body: payload });

export const toggleMockBus = (busId) => apiFetch(`${BASE}/${busId}/toggle-status`, { method: "PATCH" });

export const reverseMockBus = (busId) => apiFetch(`${BASE}/${busId}/reverse`, { method: "POST" });

export const deleteMockBus = (busId) => apiFetch(`${BASE}/${busId}`, { method: "DELETE" });

export const reseedMockBuses = () => apiFetch(`${BASE}/reseed`, { method: "POST" });
