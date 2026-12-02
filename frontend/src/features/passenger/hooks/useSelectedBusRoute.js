import { useEffect, useState } from "react";
import { loadGoogleMaps } from "@/lib/loadGoogleMaps";
import { decodePolyline } from "@/lib/routeDirections";

/**
 * Draws the opened bus's route: the stored polyline when the bus has one (no Google call),
 * otherwise a Google Routes request through its stops. Runs in the bus's current direction,
 * or its next trip's direction when it is not live.
 *
 * @param setSelectedRoute the page's route setter (the map shows that route)
 */
export function useSelectedBusRoute(selectedBus, setSelectedRoute) {
  const [routeLoading, setRouteLoading] = useState(false);
  const [routeError, setRouteError] = useState(null);

  // 7. Generate Route Polyline for Selected Registered Bus
  useEffect(() => {
    let isMounted = true;
    if (!selectedBus) return;

    async function generateSelectedBusRoute() {
      try {
        setRouteLoading(true);
        setRouteError(null);

        const isLiveBus = selectedBus.active !== false && selectedBus.isLive !== false;
        const activeDirection = isLiveBus
          ? (selectedBus.travelDirection || "FORWARD")
          : (selectedBus.nextTripDirection || selectedBus.travelDirection || "FORWARD");
        const isReverse = activeDirection === "REVERSE";

        const rawOrigin = isReverse ? selectedBus.destinationLocation : selectedBus.originLocation;
        const rawDestination = isReverse ? selectedBus.originLocation : selectedBus.destinationLocation;

        if (!rawOrigin || !rawDestination) {
          throw new Error("Selected bus does not contain a complete route.");
        }

        let waypoints = [...(selectedBus.waypoints || [])]
          .sort((a, b) => (a.orderIndex || 0) - (b.orderIndex || 0))
          .map((wp) => wp.location)
          .filter(Boolean);

        if (isReverse) {
          waypoints = waypoints.reverse();
        }

        const routePoints = [rawOrigin, ...waypoints, rawDestination];

        const originLabel = isReverse
          ? (selectedBus.destinationCity || rawOrigin.cityName || rawOrigin.placeName || "Origin")
          : (selectedBus.originCity || rawOrigin.cityName || rawOrigin.placeName || "Origin");

        const destLabel = isReverse
          ? (selectedBus.originCity || rawDestination.cityName || rawDestination.placeName || "Destination")
          : (selectedBus.destinationCity || rawDestination.cityName || rawDestination.placeName || "Destination");

        const stopMarkers = routePoints.map((point, index) => ({
          lat: Number(point.latitude),
          lng: Number(point.longitude),
          name: point.placeName || point.cityName || `Stop ${index + 1}`,
          type:
            index === 0
              ? "origin"
              : index === routePoints.length - 1
              ? "destination"
              : "waypoint",
        }));

        // OPTIMIZATION: If routePolyline was pre-computed on bus registration, use it directly!
        // Decodes compact Google Encoded Polyline (~3KB) or parses legacy JSON array.
        // 0ms latency, zero extra Google API calls, identical route path geometry.
        if (selectedBus.routePolyline) {
          try {
            let storedPath = null;
            const poly = selectedBus.routePolyline.trim();

            if (poly.startsWith("[") && poly.endsWith("]")) {
              // Legacy JSON array fallback
              storedPath = JSON.parse(poly);
            } else {
              // Google Encoded Polyline string
              storedPath = decodePolyline(poly);
            }

            if (Array.isArray(storedPath) && storedPath.length >= 2) {
              if (isReverse) {
                storedPath = [...storedPath].reverse();
              }
              if (!isMounted) return;
              setSelectedRoute({
                id: selectedBus.id,
                name: `${originLabel} → ${destLabel}`,
                color: "#FF9F1C",
                path: storedPath,
                stopMarkers,
                distanceMeters: null,
                durationMillis: null,
              });
              setRouteLoading(false);
              return;
            }
          } catch (polyErr) {
            console.warn("Failed to decode stored routePolyline, falling back to Google Routes API:", polyErr);
          }
        }

        // Fallback: Compute via Google Routes API if no pre-computed polyline exists
        const googleMaps = await loadGoogleMaps();
        if (!isMounted) return;

        const { Route: GoogleRoute } = await googleMaps.importLibrary("routes");
        const intermediates = routePoints.slice(1, -1).map((point) => ({
          location: { lat: Number(point.latitude), lng: Number(point.longitude) },
          via: true,
        }));

        const result = await GoogleRoute.computeRoutes({
          origin: { lat: Number(rawOrigin.latitude), lng: Number(rawOrigin.longitude) },
          destination: { lat: Number(rawDestination.latitude), lng: Number(rawDestination.longitude) },
          intermediates,
          travelMode: "DRIVING",
          fields: ["path", "distanceMeters", "durationMillis"],
          polylineQuality: "HIGH_QUALITY",
          optimizeWaypointOrder: false,
        });

        if (!result.routes || result.routes.length === 0) {
          throw new Error("Google returned no route.");
        }

        const route = result.routes[0];
        const roadPath = (route.path || []).map((point) => ({
          latitude: typeof point.lat === "function" ? point.lat() : point.lat,
          longitude: typeof point.lng === "function" ? point.lng() : point.lng,
        }));

        if (!isMounted) return;

        setSelectedRoute({
          id: selectedBus.id,
          name: `${originLabel} → ${destLabel}`,
          color: "#FF9F1C",
          path: roadPath,
          stopMarkers,
          distanceMeters: route.distanceMeters ?? null,
          durationMillis: route.durationMillis ?? null,
        });
        setRouteLoading(false);
      } catch (error) {
        console.error("Failed to generate selected bus route:", error);
        if (isMounted) {
          setSelectedRoute(null);
          setRouteError("Could not display the selected bus route.");
          setRouteLoading(false);
        }
      }
    }

    generateSelectedBusRoute();
    return () => {
      isMounted = false;
    };
  }, [selectedBus, setSelectedRoute]);

  return { routeLoading, routeError };
}
