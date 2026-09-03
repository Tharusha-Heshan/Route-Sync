import React, { useState, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import OwnerDashboardPanel from "../components/OwnerDashboardPanel";
import BusMap from "../components/BusMap";
import {
  ArrowLeft,
  Compass,
  Navigation,
  Clock,
  Route,
  RefreshCw,
  Play,
} from "lucide-react";
import { loadGoogleMaps } from "../lib/loadGoogleMaps";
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

  // =========================================================
  // OWNER REGISTERED
  // =========================================================

  const handleOwnerRegistered = useCallback((info) => {
    console.log("Bus registered/loaded:", info);
  }, []);

  // =========================================================
  // RESET OWNER DATA
  // =========================================================

  const handleDataReset = useCallback(() => {
    setRefreshTrigger((previous) => previous + 1);
  }, []);

  // =========================================================
  // ROUTE DATA FROM OWNER PANEL
  // =========================================================

  const handlePathChange = useCallback((data) => {
    setPathData(data);
  }, []);

  // =========================================================
  // LIVE GPS LOCATION FROM OWNER PANEL
  // =========================================================

  const handleLocationChange = useCallback((position) => {
    setLiveBusPosition(position);
  }, []);

  // =========================================================
  // SIMULATE / CALCULATE ROUTE
  // =========================================================
  //
  // IMPORTANT:
  // This is now the ONLY place in this page where
  // Google Routes computeRoutes() is called.
  //
  // Changing route inputs does NOT call Google.
  // The owner must explicitly click "Simulate Path".
  // =========================================================

  const handleSimulatePath = useCallback(async () => {
    const { originCity, destinationCity, stops } = pathData;

    // -------------------------------------------------------
    // Validate route
    // -------------------------------------------------------

    if (!stops || stops.length < 2) {
      setPreviewRoute(null);

      setRouteStats({
        distance: null,
        duration: null,
        loading: false,
      });

      return;
    }

    // -------------------------------------------------------
    // Validate coordinates
    // -------------------------------------------------------

    const stopCoords = stops
      .filter((stop) => {
        if (!stop) {
          return false;
        }

        const latitude = Number(stop.latitude);

        const longitude = Number(stop.longitude);

        return (
          Number.isFinite(latitude) &&
          Number.isFinite(longitude) &&
          !(latitude === 0 && longitude === 0)
        );
      })
      .map((stop) => ({
        latitude: Number(stop.latitude),

        longitude: Number(stop.longitude),

        name: stop.cityName || stop.placeName || "Unknown location",
      }));

    if (stopCoords.length < 2) {
      setPreviewRoute(null);

      setRouteStats({
        distance: null,
        duration: null,
        loading: false,
      });

      return;
    }

    // -------------------------------------------------------
    // Show loading state
    // -------------------------------------------------------

    setRouteStats({
      distance: null,
      duration: null,
      loading: true,
    });

    // -------------------------------------------------------
    // Create map stop markers
    // -------------------------------------------------------

    const stopMarkers = stopCoords.map((stop, index) => ({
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

    try {
      // -----------------------------------------------------
      // Load Google Maps
      // -----------------------------------------------------

      const googleMaps = await loadGoogleMaps();

      // -----------------------------------------------------
      // Load Routes library
      // -----------------------------------------------------

      const { Route: GoogleRoute } = await googleMaps.importLibrary("routes");

      // -----------------------------------------------------
      // Origin
      // -----------------------------------------------------

      const origin = {
        lat: stopCoords[0].latitude,

        lng: stopCoords[0].longitude,
      };

      // -----------------------------------------------------
      // Destination
      // -----------------------------------------------------

      const lastStop = stopCoords[stopCoords.length - 1];

      const destination = {
        lat: lastStop.latitude,
        lng: lastStop.longitude,
      };

      // -----------------------------------------------------
      // Middle waypoints
      // -----------------------------------------------------

      const intermediates = stopCoords.slice(1, -1).map((stop) => ({
        location: {
          lat: stop.latitude,
          lng: stop.longitude,
        },

        via: true,
      }));

      // -----------------------------------------------------
      // Google Routes request
      // -----------------------------------------------------

      const result = await GoogleRoute.computeRoutes({
        origin,

        destination,

        intermediates,

        travelMode: "DRIVING",

        fields: ["path", "distanceMeters", "durationMillis"],

        polylineQuality: "HIGH_QUALITY",

        optimizeWaypointOrder: false,
      });

      // -----------------------------------------------------
      // Validate result
      // -----------------------------------------------------

      if (!result.routes || result.routes.length === 0) {
        throw new Error("Google Routes returned no route.");
      }

      const route = result.routes[0];

      // -----------------------------------------------------
      // Convert Google path to application format
      // -----------------------------------------------------

      const roadPath = (route.path || [])
        .map((point) => ({
          latitude:
            typeof point.lat === "function" ? point.lat() : Number(point.lat),

          longitude:
            typeof point.lng === "function" ? point.lng() : Number(point.lng),
        }))
        .filter(
          (point) =>
            Number.isFinite(point.latitude) && Number.isFinite(point.longitude)
        );

      if (roadPath.length < 2) {
        throw new Error("Google Routes returned an empty road path.");
      }

      // -----------------------------------------------------
      // Distance
      // -----------------------------------------------------

      const totalMeters = Number(route.distanceMeters || 0);

      const distanceKm = `${(totalMeters / 1000).toFixed(1)} km`;

      // -----------------------------------------------------
      // Duration
      // -----------------------------------------------------

      const totalSeconds = Math.round(Number(route.durationMillis || 0) / 1000);

      const hours = Math.floor(totalSeconds / 3600);

      const minutes = Math.round((totalSeconds % 3600) / 60);

      const durationText =
        hours > 0 ? `${hours}h ${minutes}m` : `${minutes} mins`;

      // -----------------------------------------------------
      // Save successful route
      // -----------------------------------------------------

      setPreviewRoute({
        id: "preview-route",

        name: `${originCity || "Origin"} → ${destinationCity || "Destination"}`,

        color: "#3b82f6",

        path: roadPath,

        stopMarkers,
      });

      setRouteStats({
        distance: distanceKm,
        duration: durationText,
        loading: false,
      });
    } catch (error) {
      console.error("Google Routes calculation failed:", error);

      /*
       * Fallback:
       *
       * Show the selected locations connected
       * directly.
       *
       * This is NOT a road route.
       */

      setPreviewRoute({
        id: "preview-route",

        name: `${originCity || "Origin"} → ${destinationCity || "Destination"}`,

        color: "#3b82f6",

        path: stopCoords.map((stop) => ({
          latitude: stop.latitude,

          longitude: stop.longitude,
        })),

        stopMarkers,
      });

      setRouteStats({
        distance: null,
        duration: null,
        loading: false,
      });
    }
  }, [pathData]);

  // =========================================================
  // OWNER BUS FOR MAP
  // =========================================================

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
      {/* ===================================================
          TOP NAVIGATION
          =================================================== */}

      <div className="owner-nav-bar">
        <div className="owner-nav-title-container">
          <Compass
            size={20}
            className="owner-nav-icon"
            style={{
              color: "#3b82f6",
            }}
          />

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

      {/* ===================================================
          MAIN CONTENT
          =================================================== */}

      <div
        className={`owner-main-content ${
          ownerLoggedIn ? "owner-authenticated" : "owner-unauthenticated"
        }`}
      >
        {/* =================================================
            LEFT COLUMN
            ================================================= */}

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

              setRouteStats({
                distance: null,
                duration: null,
                loading: false,
              });
            }}
          />
        </div>

        {/* =================================================
            RIGHT COLUMN
            ================================================= */}

        {ownerLoggedIn && (
          <div className="owner-right-column">
            {/* =============================================
                ROUTE PREVIEW HEADER
                ============================================= */}

            <div className="route-preview-header">
              <div className="route-preview-title-container">
                <Navigation
                  size={18}
                  style={{
                    color: "#3b82f6",
                  }}
                />

                <span className="route-preview-title">
                  Live Route Path Preview
                </span>
              </div>

              <div className="route-stats-group">
                {/* SIMULATE BUTTON */}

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
                        style={{
                          animation: "spin 1s linear infinite",
                        }}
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

                {/* ROUTE LOADING */}

                {routeStats.loading && (
                  <span className="route-stat-badge loading">
                    <RefreshCw
                      size={10}
                      style={{
                        animation: "spin 1s linear infinite",
                      }}
                    />
                    Calculating road path...
                  </span>
                )}

                {/* DISTANCE */}

                {!routeStats.loading && routeStats.distance && (
                  <span className="route-stat-badge distance">
                    <Route size={12} />

                    {routeStats.distance}
                  </span>
                )}

                {/* DURATION */}

                {!routeStats.loading && routeStats.duration && (
                  <span className="route-stat-badge duration">
                    <Clock size={12} />

                    {routeStats.duration}
                  </span>
                )}

                {/* STOP COUNT */}

                {pathData.stops.length >= 2 && (
                  <span className="route-preview-badge">
                    {pathData.stops.length} stops active
                  </span>
                )}
              </div>
            </div>

            {/* =============================================
                STOP BAR
                ============================================= */}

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

            {/* =============================================
                MAP
                ============================================= */}

            <div className="owner-map-wrapper">
              <BusMap buses={ownerBusForMap} selectedRoute={previewRoute} />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
