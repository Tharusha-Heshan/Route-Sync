import { apiFetch } from "./client";

/** Transit graph dump for the /graph dev page. */
export const getTransitGraph = () => apiFetch("/api/graph");
