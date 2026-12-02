import { useEffect, useRef, useState } from "react";
import { loadGoogleMaps } from "../lib/loadGoogleMaps";

const TRAFFIC_REFRESH_MS = 20000;

/**
 * Traffic-aware minutes from a live bus to a stop, from Google Routes, throttled to one request
 * per key every 20s. Returns { key, minutes, remainingMetersAtRequest } for the current key, or null.
 * Use with withTrafficEta() so the distance-based progress stays the source of truth for passed/arriving.
 */
export function useTrafficEta({ key, liveBus, stopPoint, remainingMeters, enabled }) {
  const [trafficEta, setTrafficEta] = useState(null);
  const lastRequestRef = useRef({ key: "", at: 0 });
  const currentKeyRef = useRef(key);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    currentKeyRef.current = key;
  }, [key]);

  useEffect(() => {
    if (!enabled || !key || !liveBus || !stopPoint) return;

    const now = Date.now();
    const last = lastRequestRef.current;
    if (last.key === key && now - last.at < TRAFFIC_REFRESH_MS) return;
    lastRequestRef.current = { key, at: now };

    // Ignore the response if the component unmounted or moved on to another bus/stop meanwhile.
    // (Not cancelled on each position tick, or a slow response would be lost for the throttle window.)
    const isCurrent = () => mountedRef.current && currentKeyRef.current === key;
    const remainingMetersAtRequest = remainingMeters;
    const origin = { lat: Number(liveBus.latitude), lng: Number(liveBus.longitude) };
    const destination = { lat: stopPoint.latitude, lng: stopPoint.longitude };

    (async () => {
      try {
        const googleMaps = await loadGoogleMaps();
        const { Route: GoogleRoute } = await googleMaps.importLibrary("routes");
        const result = await GoogleRoute.computeRoutes({
          origin,
          destination,
          travelMode: "DRIVING",
          routingPreference: "TRAFFIC_AWARE",
          fields: ["durationMillis"],
        });
        const durationMillis = Number(result?.routes?.[0]?.durationMillis);
        if (!isCurrent()) return;
        if (!Number.isFinite(durationMillis) || durationMillis <= 0) {
          setTrafficEta(null);
          return;
        }
        setTrafficEta({ key, minutes: durationMillis / 60000, remainingMetersAtRequest });
      } catch (error) {
        // Fall back to the distance-based estimate.
        console.warn("Traffic-aware ETA unavailable:", error);
        if (isCurrent()) setTrafficEta(null);
      }
    })();
    // Re-evaluate as the bus moves; the ref throttles actual requests.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, key, liveBus?.latitude, liveBus?.longitude]);

  // Only use an estimate made for this bus and this stop.
  return trafficEta && trafficEta.key === key ? trafficEta : null;
}
