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
} from "lucide-react";
import { computeRoadRoute } from "../lib/routeDirections";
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
  });

  const [liveBusPosition, setLiveBusPosition] = useState(null);
  const [previewRoute, setPreviewRoute] = useState(null);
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

  // Compute road path for preview on explicit click
  const handleSimulatePath = useCallback(async () => {
    const { originCity, destinationCity, stops } = pathData;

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
        return Number.isFinite(lat) && Number.isFinite(lng) && !(lat === 0 && lng === 0);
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
      console.error("Route calculation failed, falling back to direct lines:", error);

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

      setPreviewRoute({
        id: "preview-route",
        name: `${originCity || "Origin"} → ${destinationCity || "Destination"}`,
        color: "#3b82f6",
        path: stopCoords.map((s) => ({ latitude: s.latitude, longitude: s.longitude })),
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

  return (
    <div className="owner-dashboard-page">
      {/* TOP NAVIGATION */}
      <div className="owner-nav-bar">
        <div className="owner-nav-title-container">
          <Compass size={20} className="owner-nav-icon" style={{ color: "#3b82f6" }} />
          <span className="owner-nav-title">OmniBus Tracker</span>
          <span className="owner-nav-badge">Owner Portal</span>
        </div>

        <button
          type="button"
          onClick={() => navigate("/")}
          className="owner-nav-back-btn"
        >
          <ArrowLeft size={14} />
          Passenger Map
        </button>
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
                <span className="route-preview-title">Live Route Path Preview</span>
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
              <BusMap buses={ownerBusForMap} selectedRoute={previewRoute} />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
