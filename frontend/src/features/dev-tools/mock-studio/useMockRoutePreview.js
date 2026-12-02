import { useEffect, useMemo, useState } from "react";
import { previewMockRoute } from "@/api/mockBuses";
import { computeRoadRoute, computeOsrmRoute, decodePolyline } from "@/lib/routeDirections";
import { computeH3CellsForPath, computeMultiLevelH3Layers } from "@/lib/h3Transit";
import { haversineDistanceMeters } from "@/features/passenger/lib/busProgress";

/**
 * Road route for the stops in the mock bus form, recomputed 400 ms after they change:
 * Google in the browser, then OSRM in the browser, then the backend's routing chain.
 * Also returns the H3 coverage layers for the map.
 */
export function useMockRoutePreview({ originLocation, destinationLocation, waypoints }) {
  // Computed Route & H3 State
  const [routeStats, setRouteStats] = useState({
    distanceMeters: null,
    durationMillis: null,
    totalPoints: 0,
    loading: false,
    error: null,
  });
  const [computedPolyline, setComputedPolyline] = useState(null);
  const [computedPath, setComputedPath] = useState([]);

  // Compute road route polyline whenever origin, waypoints, or destination change
  useEffect(() => {
    let isMounted = true;

    async function updateRoutePreview() {
      if (!originLocation || !destinationLocation) {
        setComputedPolyline(null);
        setComputedPath([]);
        setRouteStats({
          distanceMeters: null,
          durationMillis: null,
          totalPoints: 0,
          loading: false,
          error: null,
        });
        return;
      }

      setRouteStats((prev) => ({ ...prev, loading: true, error: null }));

      const stopsForRoute = [
        originLocation,
        ...waypoints.map((wp) => wp.location).filter(Boolean),
        destinationLocation,
      ].filter(
        (stop) =>
          stop &&
          Number.isFinite(Number(stop.latitude)) &&
          Number.isFinite(Number(stop.longitude))
      );

      try {
        const result = await computeRoadRoute(stopsForRoute);
        if (!isMounted) return;

        if (result && result.path && result.path.length >= 2) {
          setComputedPath(result.path);
          setComputedPolyline(result.encodedPolyline || JSON.stringify(result.path));
          setRouteStats({
            distanceMeters: result.distanceMeters,
            durationMillis: result.durationMillis,
            totalPoints: result.path.length,
            loading: false,
            error: null,
          });
        } else {
          throw new Error("Could not compute road route");
        }
      } catch (err) {
        if (!isMounted) return;
        console.warn("Google road route failed in the browser, trying OSRM:", err);

        // Fallback 1: OSRM straight from the browser (works even when the backend's
        // outbound HTTPS is blocked, e.g. by antivirus TLS scanning).
        try {
          const osrm = await computeOsrmRoute(stopsForRoute);
          if (!isMounted) return;
          setComputedPath(osrm.path);
          setComputedPolyline(osrm.encodedPolyline);
          setRouteStats({
            distanceMeters: osrm.distanceMeters,
            durationMillis: osrm.durationMillis,
            totalPoints: osrm.path.length,
            loading: false,
            error: null,
          });
          return;
        } catch (osrmErr) {
          if (!isMounted) return;
          console.warn("OSRM road route failed in the browser, asking the backend instead:", osrmErr);
        }

        // Fallback 2: backend routing (Google server key -> OSRM -> straight line), same chain the seeder uses.
        try {
          const resp = await previewMockRoute({
            originLocation,
            destinationLocation,
            waypoints: waypoints
              .filter((wp) => wp.location)
              .map((wp, i) => ({ location: wp.location, orderIndex: i + 1 })),
          });
          if (!resp.ok) throw new Error(`Backend route preview returned ${resp.status}`);
          const { encodedPolyline } = await resp.json();
          const path = encodedPolyline ? decodePolyline(encodedPolyline) : [];
          if (!isMounted) return;
          if (path.length < 2) throw new Error("Backend returned an empty road path");

          let meters = 0;
          for (let i = 1; i < path.length; i++) {
            meters += haversineDistanceMeters(
              path[i - 1].latitude, path[i - 1].longitude, path[i].latitude, path[i].longitude
            );
          }
          setComputedPath(path);
          setComputedPolyline(encodedPolyline);
          setRouteStats({
            distanceMeters: Math.round(meters),
            durationMillis: null,
            totalPoints: path.length,
            loading: false,
            error: null,
          });
        } catch (fallbackErr) {
          if (!isMounted) return;
          console.warn("Backend road route fallback failed:", fallbackErr);
          setComputedPath([]);
          setComputedPolyline(null);
          setRouteStats((prev) => ({
            ...prev,
            loading: false,
            error: "Unable to calculate road route between these points.",
          }));
        }
      }
    }

    const timer = setTimeout(updateRoutePreview, 400);
    return () => {
      isMounted = false;
      clearTimeout(timer);
    };
  }, [originLocation, destinationLocation, waypoints]);

  // Compute multi-level H3 layers for the preview path
  const h3Layers = useMemo(() => {
    if (!computedPath || computedPath.length === 0) return null;
    const baseCells = computeH3CellsForPath(computedPath, 9);
    return computeMultiLevelH3Layers(baseCells);
  }, [computedPath]);

  return { routeStats, computedPolyline, setComputedPolyline, computedPath, setComputedPath, h3Layers };
}
