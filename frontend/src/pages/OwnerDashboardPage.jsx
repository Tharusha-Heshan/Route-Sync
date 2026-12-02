import React, { useState, useCallback, useRef } from "react";
import OwnerDashboardPanel from "@/features/owner/components/OwnerDashboardPanel";
import BusMap from "@/components/map/BusMap";
import { ChevronRight, Route as RouteIcon } from "lucide-react";
import AppTopbar from "@/components/layout/AppTopbar";
import { COLORS } from "@/lib/theme";
import { decodePolyline } from "@/lib/routeDirections";
import { auth } from "@/lib/firebase";
import { previewBusRoute } from "@/api/buses";
import { readError } from "@/api/client";

function toStopPayload(loc) {
  if (!loc) return null;
  return {
    placeId: loc.placeId || null,
    placeName: loc.placeName || null,
    cityName: loc.cityName || "",
    latitude: Number(loc.latitude),
    longitude: Number(loc.longitude),
  };
}
import "./OwnerDashboardPage.css";

export default function OwnerDashboardPage() {
  const [refreshTrigger, setRefreshTrigger] = useState(0);

  const [pathData, setPathData] = useState({
    plateNumber: "",
    routeNumber: "",
    originCity: "",
    destinationCity: "",
    originLocation: null,
    destinationLocation: null,
    middleStops: [],
    stops: [],
    travelDirection: "FORWARD",
    routePolyline: null,
  });

  const [liveBusPosition, setLiveBusPosition] = useState(null);
  const [previewRoute, setPreviewRoute] = useState(null);
  const [showHexagons, setShowHexagons] = useState(true);
  const [routeStats, setRouteStats] = useState({
    distance: null,
    duration: null,
    loading: false,
  });

  const [ownerLoggedIn, setOwnerLoggedIn] = useState(false);

  // Pin on map for the route form. The panel registers where picked points go (pinSinkRef).
  const [pinTarget, setPinTarget] = useState(null);
  const pinSinkRef = useRef(null);
  const mapAreaRef = useRef(null);

  const registerPinSink = useCallback((fn) => {
    pinSinkRef.current = fn;
  }, []);

  const handleRequestPin = useCallback((target) => {
    setPinTarget(target);
    // On phones the map sits below the form, so bring it into view.
    if (target && window.matchMedia("(max-width: 900px)").matches) {
      mapAreaRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, []);

  const deliverPin = (target, coords) => {
    setPinTarget(null);
    if (pinSinkRef.current) pinSinkRef.current(target, coords);
  };

  const handleOwnerRegistered = useCallback((info) => {
    console.log("Bus registered/loaded:", info);
  }, []);

  const handleDataReset = useCallback(() => {
    setRefreshTrigger((previous) => previous + 1);
  }, []);

  const handlePathChange = useCallback((data) => {
    setPathData(data);
  }, []);

  const handleLocationChange = useCallback((position) => {
    setLiveBusPosition(position);
  }, []);

  // Compute or restore road path for preview
  const handleSimulatePath = useCallback(async () => {
    const {
      originCity,
      destinationCity,
      stops,
      routePolyline,
      travelDirection,
    } = pathData;

    if (!stops || stops.length < 2) {
      setPreviewRoute(null);
      setRouteStats({ distance: null, duration: null, loading: false });
      return;
    }

    const stopCoords = stops
      .filter((stop) => {
        if (!stop) return false;
        const lat = Number(stop.latitude);
        const lng = Number(stop.longitude);
        return (
          Number.isFinite(lat) &&
          Number.isFinite(lng) &&
          !(lat === 0 && lng === 0)
        );
      })
      .map((stop) => ({
        latitude: Number(stop.latitude),
        longitude: Number(stop.longitude),
        name: stop.cityName || stop.placeName || "Unknown location",
      }));

    if (stopCoords.length < 2) {
      setPreviewRoute(null);
      setRouteStats({ distance: null, duration: null, loading: false });
      return;
    }

    const fallbackMarkers = stopCoords.map((stop, index) => ({
      lat: stop.latitude,
      lng: stop.longitude,
      name: stop.name,
      type:
        index === 0
          ? "origin"
          : index === stopCoords.length - 1
          ? "destination"
          : "intermediate",
    }));

    // 1. FAST PATH: If routePolyline was pre-computed and stored in database, use it directly!
    // Exact same path as stored in DB and shown to passengers. Zero latency, no Google API calls.
    if (routePolyline) {
      try {
        let storedPath = null;
        const poly = routePolyline.trim();

        if (poly.startsWith("[") && poly.endsWith("]")) {
          storedPath = JSON.parse(poly);
        } else {
          storedPath = decodePolyline(poly);
        }

        if (Array.isArray(storedPath) && storedPath.length >= 2) {
          const isReverse = travelDirection === "REVERSE";
          if (isReverse) {
            storedPath = [...storedPath].reverse();
          }

          setPreviewRoute({
            id: "preview-route",
            name: `${originCity || "Origin"} → ${
              destinationCity || "Destination"
            }`,
            color: COLORS.accent,
            path: storedPath,
            stopMarkers: fallbackMarkers,
          });

          setRouteStats({
            distance: null,
            duration: null,
            loading: false,
          });
          return;
        }
      } catch (err) {
        console.warn(
          "Failed to decode stored routePolyline in owner dashboard, computing via API:",
          err
        );
      }
    }

    // 2. No stored road path yet (registering, or stops edited): the server computes a preview.
    // Stops go in their saved (outbound) order; the path is flipped for display on a return trip.
    setRouteStats({ distance: null, duration: null, loading: true });

    try {
      const user = auth.currentUser;
      if (!user) throw new Error("Sign in to preview the road path");
      const res = await previewBusRoute(user, {
        originLocation: toStopPayload(pathData.routeOrigin),
        middleStops: (pathData.middleStops || []).map((s) => toStopPayload(s.location)).filter(Boolean),
        destinationLocation: toStopPayload(pathData.routeDestination),
      });
      if (!res.ok) throw new Error(await readError(res, `Route preview failed (${res.status})`));
      const result = await res.json();

      let path = decodePolyline(result.encodedPolyline || "");
      if (path.length < 2) throw new Error("The server returned an empty road path");
      if (travelDirection === "REVERSE") path = [...path].reverse();

      setPreviewRoute({
        id: "preview-route",
        name: `${originCity || "Origin"} → ${destinationCity || "Destination"}`,
        color: COLORS.accent,
        path,
        stopMarkers: fallbackMarkers,
        h3Cells: Array.isArray(result.h3Cells) ? result.h3Cells : [],
      });

      setRouteStats({
        distance: result.distanceMeters ? `${(result.distanceMeters / 1000).toFixed(1)} km` : null,
        duration: result.durationSeconds ? `${Math.round(result.durationSeconds / 60)} min` : null,
        loading: false,
      });
    } catch (error) {
      console.error(
        "Route calculation failed, falling back to direct lines:",
        error
      );

      setPreviewRoute({
        id: "preview-route",
        name: `${originCity || "Origin"} → ${destinationCity || "Destination"}`,
        color: COLORS.accent,
        path: stopCoords.map((s) => ({
          latitude: s.latitude,
          longitude: s.longitude,
        })),
        stopMarkers: fallbackMarkers,
      });

      setRouteStats({ distance: null, duration: null, loading: false });
    }
  }, [pathData]);

  const ownerBusForMap =
    pathData.busId && liveBusPosition
      ? [
          {
            id: pathData.busId,
            plateNumber: pathData.plateNumber,
            routeNumber: pathData.routeNumber,
            active: true,
            latitude: liveBusPosition.lat,
            longitude: liveBusPosition.lng,
          },
        ]
      : [];

  // Coverage cells come from the server: the preview's, or the saved route's
  const h3Hexagons = previewRoute?.h3Cells || pathData.h3Cells || [];

  const stopCount = pathData.stops.length;

  return (
    <div className="owner-shell">
      <AppTopbar title="Owner console" />

      <div className={`owner-body ${ownerLoggedIn ? "is-authed" : "is-guest"}`}>
        <aside className="owner-side">
          <OwnerDashboardPanel
            key={refreshTrigger}
            onAuthStatusChange={(loggedIn) => {
              setOwnerLoggedIn(loggedIn);
            }}
            onRegistered={(info) => {
              setOwnerLoggedIn(true);
              handleOwnerRegistered(info);
            }}
            onDataDeleted={handleDataReset}
            onPathChange={handlePathChange}
            activePinTarget={pinTarget}
            onRequestPin={handleRequestPin}
            registerPinSink={registerPinSink}
            onLocationChange={handleLocationChange}
            onSignedOut={() => {
              setOwnerLoggedIn(false);
              setPinTarget(null);
              setLiveBusPosition(null);
              setPathData({
                plateNumber: "",
                routeNumber: "",
                originCity: "",
                destinationCity: "",
                originLocation: null,
                destinationLocation: null,
                middleStops: [],
                stops: [],
              });
              setPreviewRoute(null);
              setRouteStats({ distance: null, duration: null, loading: false });
            }}
          />
        </aside>

        {ownerLoggedIn && (
          <main className="owner-map" ref={mapAreaRef}>
            <BusMap
              buses={ownerBusForMap}
              selectedRoute={previewRoute}
              h3Hexagons={h3Hexagons}
              showH3Hexagons={showHexagons}
              // While the route form is open its stops are shown as pins; start and end can be dragged.
              pickupLocation={pathData.isEditingRoute ? pathData.routeOrigin : null}
              dropoffLocation={pathData.isEditingRoute ? pathData.routeDestination : null}
              waypointMarkers={
                pathData.isEditingRoute
                  ? (pathData.middleStops || [])
                      .map((s, i) => (s.location ? { ...s.location, orderIndex: i + 1 } : null))
                      .filter(Boolean)
                  : []
              }
              pinPickerMode={
                pinTarget === "origin" ? "origin" : pinTarget === "destination" ? "destination" : pinTarget ? "waypoint" : null
              }
              onPickupPinned={(coords) => deliverPin("origin", coords)}
              onDropoffPinned={(coords) => deliverPin("destination", coords)}
              onWaypointPinned={(coords) => pinTarget && deliverPin(pinTarget, coords)}
            />

            <div className="owner-map-toolbar ui-floating">
              <div className="owner-map-toolbar-main">
                <span className="ui-section-title">Route preview</span>
                {stopCount > 0 ? (
                  <ol className="owner-stops" aria-label="Stops in order">
                    {pathData.stops.map((stop, idx) => (
                      <li key={`${stop.placeId || stop.placeName || "stop"}-${idx}`}>
                        {idx > 0 && <ChevronRight size={14} aria-hidden="true" />}
                        <span className={`owner-stop ${idx === 0 ? "is-start" : idx === stopCount - 1 ? "is-end" : ""}`}>
                          {stop.cityName || stop.placeName || "Unnamed stop"}
                        </span>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <span className="ui-section-hint">Add a start and end to see your route</span>
                )}
              </div>

              <div className="owner-map-toolbar-side">
                {!routeStats.loading && (routeStats.distance || routeStats.duration) && (
                  <span className="owner-route-stats ui-num">
                    {[routeStats.distance, routeStats.duration].filter(Boolean).join(" · ")}
                  </span>
                )}

                <button
                  type="button"
                  className="owner-hex-toggle"
                  role="switch"
                  aria-checked={showHexagons}
                  onClick={() => setShowHexagons((prev) => !prev)}
                  title="Show the H3 cells passengers are matched against"
                >
                  <span className="ui-switch" aria-checked={showHexagons} />
                  Coverage
                  {h3Hexagons.length > 0 && <span className="ui-mono ui-muted">{h3Hexagons.length}</span>}
                </button>

                <button
                  type="button"
                  onClick={handleSimulatePath}
                  disabled={routeStats.loading || stopCount < 2}
                  className="ui-btn ui-btn--primary ui-btn--sm"
                >
                  {routeStats.loading ? (
                    <>
                      <span className="ui-spinner" />
                      Drawing
                    </>
                  ) : (
                    <>
                      <RouteIcon size={14} />
                      Draw road path
                    </>
                  )}
                </button>
              </div>
            </div>
          </main>
        )}
      </div>
    </div>
  );
}
