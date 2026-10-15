import React, { useState, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import OwnerDashboardPanel from "../components/owner/OwnerDashboardPanel";
import BusMap from "../components/common/BusMap";
import {
  ArrowLeft,
  Compass,
  Navigation,
  Clock,
  Route,
  RefreshCw,
  Play,
  Hexagon,
} from "lucide-react";
import { computeRoadRoute, decodePolyline } from "../lib/routeDirections";
import { computeH3CellsForPath } from "../lib/h3Transit";
import "./OwnerDashboardPage.css";

export default function OwnerDashboardPage() {
  const navigate = useNavigate();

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
            color: "#3b82f6",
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

    // 2. SLOW PATH: If no stored polyline exists (e.g. during registration), compute via Google Routes API
    setRouteStats({ distance: null, duration: null, loading: true });

    try {
      const result = await computeRoadRoute(stopCoords);

      setPreviewRoute({
        id: "preview-route",
        name: `${originCity || "Origin"} → ${destinationCity || "Destination"}`,
        color: "#3b82f6",
        path: result.path,
        stopMarkers: result.stopMarkers,
      });

      setRouteStats({
        distance: result.distanceKm,
        duration: result.durationText,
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
        color: "#3b82f6",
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

  // Compute yellow H3 hexagons along the preview route path (or fallback to stops)
  const h3Hexagons = React.useMemo(() => {
    const points =
      previewRoute?.path && previewRoute.path.length > 0
        ? previewRoute.path
        : pathData.stops;
    return computeH3CellsForPath(points, 9);
  }, [previewRoute?.path, pathData.stops]);

  return (
    <div className="owner-dashboard-page">
      {/* TOP NAVIGATION */}
      <div className="owner-nav-bar">
        <div className="owner-nav-title-container">
          <Compass
            size={20}
            className="owner-nav-icon"
            style={{ color: "#3b82f6" }}
          />
          <span className="owner-nav-title">Route Sync</span>
          <span className="owner-nav-badge">Owner Portal</span>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <button
            type="button"
            onClick={() => navigate("/graph")}
            className="owner-nav-back-btn"
            style={{ borderColor: "rgba(250, 204, 21, 0.4)", color: "#facc15" }}
          >
            <Hexagon size={14} />
            Transit Graph
          </button>

          <button
            type="button"
            onClick={() => navigate("/")}
            className="owner-nav-back-btn"
          >
            <ArrowLeft size={14} />
            Passenger Map
          </button>
        </div>
      </div>

      {/* MAIN CONTENT */}
      <div
        className={`owner-main-content ${
          ownerLoggedIn ? "owner-authenticated" : "owner-unauthenticated"
        }`}
      >
        {/* LEFT COLUMN: OWNER DASHBOARD PANEL */}
        <div className="owner-left-column">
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
            onLocationChange={handleLocationChange}
            onSignedOut={() => {
              setOwnerLoggedIn(false);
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
        </div>

        {/* RIGHT COLUMN: PREVIEW MAP & ROUTE STATS */}
        {ownerLoggedIn && (
          <div className="owner-right-column">
            <div className="route-preview-header">
              <div className="route-preview-title-container">
                <Navigation size={18} style={{ color: "#3b82f6" }} />
                <span className="route-preview-title">
                  Live Route Path Preview
                </span>
              </div>

              <div className="route-stats-group">
                <button
                  type="button"
                  onClick={handleSimulatePath}
                  disabled={
                    routeStats.loading ||
                    !pathData.stops ||
                    pathData.stops.length < 2
                  }
                  className="route-simulate-btn"
                >
                  {routeStats.loading ? (
                    <>
                      <RefreshCw
                        size={12}
                        style={{ animation: "spin 1s linear infinite" }}
                      />
                      Calculating...
                    </>
                  ) : (
                    <>
                      <Play size={12} />
                      Simulate Path
                    </>
                  )}
                </button>

                {/* H3 Hexagons Toggle Button */}
                <button
                  type="button"
                  onClick={() => setShowHexagons((prev) => !prev)}
                  className={`route-h3-toggle-btn ${showHexagons ? "active" : ""}`}
                  title="Toggle H3 yellow transit hexagons"
                >
                  <Hexagon size={13} fill={showHexagons ? "#facc15" : "none"} />
                  <span>H3 Hexagons {h3Hexagons.length > 0 ? `(${h3Hexagons.length})` : ""}</span>
                </button>

                {routeStats.loading && (
                  <span className="route-stat-badge loading">
                    <RefreshCw
                      size={10}
                      style={{ animation: "spin 1s linear infinite" }}
                    />
                    Calculating road path...
                  </span>
                )}

                {!routeStats.loading && routeStats.distance && (
                  <span className="route-stat-badge distance">
                    <Route size={12} />
                    {routeStats.distance}
                  </span>
                )}

                {!routeStats.loading && routeStats.duration && (
                  <span className="route-stat-badge duration">
                    <Clock size={12} />
                    {routeStats.duration}
                  </span>
                )}

                {pathData.stops.length >= 2 && (
                  <span className="route-preview-badge">
                    {pathData.stops.length} stops active
                  </span>
                )}
              </div>
            </div>

            {/* STOPS PILLS */}
            {pathData.stops.length > 0 && (
              <div className="route-stops-bar">
                {pathData.stops.map((stop, idx) => (
                  <React.Fragment
                    key={`${stop.placeId || stop.placeName || "stop"}-${idx}`}
                  >
                    {idx > 0 && <span className="route-stop-arrow">→</span>}
                    <span
                      className={`route-stop-pill ${
                        idx === 0
                          ? "origin"
                          : idx === pathData.stops.length - 1
                          ? "destination"
                          : "intermediate"
                      }`}
                    >
                      {idx === 0
                        ? "A: "
                        : idx === pathData.stops.length - 1
                        ? "B: "
                        : `${idx}: `}
                      {stop.cityName || stop.placeName || "Unknown location"}
                    </span>
                  </React.Fragment>
                ))}
              </div>
            )}

            {/* MAP */}
            <div className="owner-map-wrapper">
              <BusMap
                buses={ownerBusForMap}
                selectedRoute={previewRoute}
                h3Hexagons={h3Hexagons}
                showH3Hexagons={showHexagons}
                h3HexagonColor="#facc15"
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
