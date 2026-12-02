import { useEffect, useState } from "react";
import { decodePolyline } from "@/lib/routeDirections";

/**
 * Draws the opened bus's route from its stored road path (computed by the server when the route was
 * saved); straight lines between the stops for old data without one. Runs in the bus's current direction,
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
            console.warn("Failed to decode the stored road path, drawing straight lines instead:", polyErr);
          }
        }

        // Every saved bus gets a road path from the server. Old rows without one: straight lines
        // between the stops, so nothing is computed in the browser.
        console.warn(`Bus ${selectedBus.id} has no stored road path; drawing straight lines between its stops`);
        if (!isMounted) return;
        setSelectedRoute({
          id: selectedBus.id,
          name: `${originLabel} → ${destLabel}`,
          color: "#FF9F1C",
          path: routePoints.map((point) => ({
            latitude: Number(point.latitude),
            longitude: Number(point.longitude),
          })),
          stopMarkers,
          distanceMeters: null,
          durationMillis: null,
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
