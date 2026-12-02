import { useEffect, useRef, useState } from "react";
import { getTrafficEta } from "@/api/eta";

const TRAFFIC_REFRESH_MS = 20000;

/**
 * Traffic-aware minutes from a live bus to a stop, from the server (which asks Google with its own key
 * and shares answers between passengers at the same stop), throttled to one request per key every 20s. Returns { key, minutes, remainingMetersAtRequest } for the current key, or null.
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
    // The server reads the bus position from live tracking; only the bus and the stop are sent.
    const busId = liveBus.id;

    (async () => {
      try {
        const minutes = await getTrafficEta(busId, stopPoint);
        if (!isCurrent()) return;
        if (minutes == null) {
          setTrafficEta(null);
          return;
        }
        setTrafficEta({ key, minutes, remainingMetersAtRequest });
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
