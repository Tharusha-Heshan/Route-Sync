import React, { useState, useCallback, useEffect, useRef } from "react";
import OwnerDashboardPanel from "@/features/owner/components/OwnerDashboardPanel";
import BusMap from "@/components/map/BusMap";
import { ChevronRight } from "lucide-react";
import AppTopbar from "@/components/layout/AppTopbar";
import useSheetDrag from "@/hooks/useSheetDrag";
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

const PHONE_QUERY = "(max-width: 768px)";

const PREVIEW_DEBOUNCE_MS = 900;
const NO_STATS = { distance: null, duration: null, loading: false, note: null };

function coordKey(loc) {
  if (!loc) return null;
  const lat = Number(loc.latitude);
  const lng = Number(loc.longitude);
  return Number.isFinite(lat) && Number.isFinite(lng) ? `${lat.toFixed(6)},${lng.toFixed(6)}` : null;
}

/**
 * Draws the road path for the owner's stops: the saved path when the stops are unchanged, otherwise one
 * computed by the server (cached per stops), or straight lines when that fails. `isCurrent()` turns false
 * once newer stops have arrived, so a slow answer never overwrites a newer preview.
 */
async function drawRoutePreview(pathData, cache, isCurrent, setPreviewRoute, setRouteStats) {
  const { originCity, destinationCity, stops, routePolyline, travelDirection } = pathData;
  const isReverse = travelDirection === "REVERSE";
  const name = `${originCity || "Origin"} → ${destinationCity || "Destination"}`;

  const stopCoords = (stops || [])
    .filter((stop) => coordKey(stop) && !(Number(stop.latitude) === 0 && Number(stop.longitude) === 0))
    .map((stop) => ({
      latitude: Number(stop.latitude),
      longitude: Number(stop.longitude),
      name: stop.cityName || stop.placeName || "Unknown location",
    }));

  if (stopCoords.length < 2) {
    setPreviewRoute(null);
    setRouteStats(NO_STATS);
    return;
  }

  const stopMarkers = stopCoords.map((stop, index) => ({
    lat: stop.latitude,
    lng: stop.longitude,
    name: stop.name,
    type: index === 0 ? "origin" : index === stopCoords.length - 1 ? "destination" : "intermediate",
  }));
  const show = (path) =>
    setPreviewRoute({ id: "preview-route", name, color: COLORS.accent, path, stopMarkers });

  // 1. The saved road path, exactly as passengers see it: no server call.
  if (routePolyline) {
    try {
      const poly = routePolyline.trim();
      const stored = poly.startsWith("[") && poly.endsWith("]") ? JSON.parse(poly) : decodePolyline(poly);
      if (Array.isArray(stored) && stored.length >= 2) {
        show(isReverse ? [...stored].reverse() : stored);
        setRouteStats(NO_STATS);
        return;
      }
    } catch (err) {
      console.warn("Could not read the saved road path, asking the server:", err);
    }
  }

  // 2. Stops changed (or a new route): the server computes the path from the stops in their saved
  // (outbound) order; it is flipped for display on a return trip.
  const payload = {
    originLocation: toStopPayload(pathData.routeOrigin),
    middleStops: (pathData.middleStops || []).map((s) => toStopPayload(s.location)).filter(Boolean),
    destinationLocation: toStopPayload(pathData.routeDestination),
  };
  if (!payload.originLocation || !payload.destinationLocation) return;
  const cacheKey = JSON.stringify(payload);

  let result = cache.get(cacheKey);
  if (!result) {
    setRouteStats({ ...NO_STATS, loading: true });
    try {
      const user = auth.currentUser;
      if (!user) throw new Error("Sign in to preview the road path");
      const res = await previewBusRoute(user, payload);
      if (!res.ok) throw new Error(await readError(res, `Route preview failed (${res.status})`));
      result = await res.json();
      if (decodePolyline(result.encodedPolyline || "").length < 2) {
        throw new Error("The server returned an empty road path");
      }
      cache.set(cacheKey, result);
    } catch (error) {
      if (!isCurrent()) return;
      console.error("Road path preview failed, showing straight lines:", error);
      show(stopCoords.map((s) => ({ latitude: s.latitude, longitude: s.longitude })));
      setRouteStats({ ...NO_STATS, note: error.message || "Road path unavailable" });
      return;
    }
  }
  if (!isCurrent()) return;

  const path = decodePolyline(result.encodedPolyline);
  show(isReverse ? [...path].reverse() : path);
  setRouteStats({
    ...NO_STATS,
    distance: result.distanceMeters ? `${(result.distanceMeters / 1000).toFixed(1)} km` : null,
    duration: result.durationSeconds ? `${Math.round(result.durationSeconds / 60)} min` : null,
  });
}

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
  const [routeStats, setRouteStats] = useState(NO_STATS);

  const [ownerLoggedIn, setOwnerLoggedIn] = useState(false);

  // Pin on map for the route form. The panel registers where picked points go (pinSinkRef).
  const [pinTarget, setPinTarget] = useState(null);
  const pinSinkRef = useRef(null);
  const mapAreaRef = useRef(null);

  // Phones: the panel is a drawer over the map, open by default so the bus data and the map show together.
  const [isSheetOpen, setIsSheetOpen] = useState(true);
  const sheetRef = useRef(null);
  const sheetDragHandlers = useSheetDrag({
    sheetRef,
    open: isSheetOpen,
    setOpen: setIsSheetOpen,
    peekPx: 32,
    enabled: () => window.matchMedia(PHONE_QUERY).matches,
  });

  const registerPinSink = useCallback((fn) => {
    pinSinkRef.current = fn;
  }, []);

  const handleRequestPin = useCallback((target) => {
    setPinTarget(target);
    if (!target) return;
    if (window.matchMedia(PHONE_QUERY).matches) {
      // The drawer covers part of the map: tuck it away while the owner picks a point.
      setIsSheetOpen(false);
    } else if (window.matchMedia("(max-width: 900px)").matches) {
      // Small tablets stack the map below the form, so bring it into view.
      mapAreaRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, []);

  const deliverPin = (target, coords) => {
    setPinTarget(null);
    setIsSheetOpen(true);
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

  // Road path preview, redrawn whenever the stops (or the saved path, or the direction) change.
  // A saved path is drawn at once; otherwise the server computes one after a short pause, so dragging
  // a pin or typing does not fire a request per change. Results are cached per set of stops.
  const pathDataRef = useRef(pathData);
  useEffect(() => {
    pathDataRef.current = pathData;
  });
  const previewCacheRef = useRef(new Map());
  const previewSeqRef = useRef(0);

  const routeKey = JSON.stringify({
    origin: coordKey(pathData.routeOrigin),
    middle: (pathData.middleStops || []).map((s) => coordKey(s.location)),
    destination: coordKey(pathData.routeDestination),
    direction: pathData.travelDirection || "FORWARD",
    saved: pathData.routePolyline ? `${pathData.routePolyline.length}:${pathData.routePolyline.slice(0, 24)}` : null,
    names: (pathData.stops || []).map((s) => s?.cityName || s?.placeName || ""),
  });

  useEffect(() => {
    const seq = ++previewSeqRef.current;
    const isCurrent = () => seq === previewSeqRef.current;
    const hasSavedPath = Boolean(pathDataRef.current.routePolyline);
    const timer = setTimeout(
      () => drawRoutePreview(pathDataRef.current, previewCacheRef.current, isCurrent, setPreviewRoute, setRouteStats),
      hasSavedPath ? 0 : PREVIEW_DEBOUNCE_MS
    );
    return () => clearTimeout(timer);
  }, [routeKey]);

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

  const stopCount = pathData.stops.length;

  return (
    <div className="owner-shell">
      <AppTopbar title="Owner console" />

      <div className={`owner-body ${ownerLoggedIn ? "is-authed" : "is-guest"}`}>
        <aside className={`owner-side ${isSheetOpen ? "" : "is-collapsed"}`} ref={sheetRef}>
          {ownerLoggedIn && (
            // Phones only: the drawer handle; drag it down to close, up to open, or tap it.
            <div className="owner-sheet-head" {...sheetDragHandlers}>
              <button
                type="button"
                className="owner-sheet-grabber"
                onClick={() => setIsSheetOpen((open) => !open)}
                aria-label={isSheetOpen ? "Show more map" : "Show bus details"}
                aria-expanded={isSheetOpen}
              >
                <span />
              </button>
            </div>
          )}
          <div className="owner-side-scroll">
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
                setRouteStats(NO_STATS);
              }}
            />
          </div>
        </aside>

        {ownerLoggedIn && (
          <main className="owner-map" ref={mapAreaRef}>
            <BusMap
              buses={ownerBusForMap}
              selectedRoute={previewRoute}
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
                  // Only the trip ends: points in between just guide the road path, they are not stops.
                  <ol className="owner-stops" aria-label="Start and end">
                    {[pathData.stops[0], pathData.stops[stopCount - 1]].map((stop, idx) => (
                      <li key={idx === 0 ? "start" : "end"}>
                        {idx > 0 && <ChevronRight size={14} aria-hidden="true" />}
                        <span className={`owner-stop ${idx === 0 ? "is-start" : "is-end"}`}>
                          {stop.cityName || stop.placeName || (idx === 0 ? "Start" : "End")}
                        </span>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <span className="ui-section-hint">Add a start and end to see your route</span>
                )}
              </div>

              <div className="owner-map-toolbar-side">
                {routeStats.loading ? (
                  <span className="owner-route-stats ui-muted">
                    <span className="ui-spinner" />
                    Updating road path
                  </span>
                ) : routeStats.note ? (
                  <span className="owner-route-stats ui-muted" title={routeStats.note}>
                    Straight lines shown: road path unavailable
                  </span>
                ) : (
                  (routeStats.distance || routeStats.duration) && (
                    <span className="owner-route-stats ui-num">
                      {[routeStats.distance, routeStats.duration].filter(Boolean).join(" · ")}
                    </span>
                  )
                )}
              </div>
            </div>
          </main>
        )}
      </div>
    </div>
  );
}
