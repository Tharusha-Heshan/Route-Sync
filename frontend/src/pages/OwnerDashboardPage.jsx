import React, { useState, useCallback, useEffect } from "react";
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

  const handleOwnerRegistered = useCallback((info) => {
    console.log("Bus registered/loaded:", info);
  }, []);

  const handleDataReset = useCallback(() => {
    setRefreshTrigger((prev) => prev + 1);
  }, []);

  // Update real-time route path on map preview as owner types/selects stops
  const handlePathChange = useCallback((data) => {
    setPathData(data);
  }, []);

  const handleLocationChange = useCallback((position) => {
    setLiveBusPosition(position);
  }, []);

  useEffect(() => {
    let isMounted = true;

    const { originCity, destinationCity, stops } = pathData;

    if (!stops || stops.length < 2) {
      setPreviewRoute(null);
      setRouteStats({
        distance: null,
        duration: null,
        loading: false,
      });
      return;
    }

    const stopCoords = stops
      .filter(
        (stop) =>
          stop &&
          typeof stop.latitude === "number" &&
          typeof stop.longitude === "number"
      )
      .map((stop) => ({
        latitude: stop.latitude,
        longitude: stop.longitude,
        name: stop.cityName || stop.placeName || "Unknown",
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

    setRouteStats({
      distance: null,
      duration: null,
      loading: true,
    });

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

    loadGoogleMaps()
      .then(async (googleMaps) => {
        if (!isMounted) return;

        try {
          const { Route: GoogleRoute } = await googleMaps.importLibrary(
            "routes"
          );

          const origin = {
            lat: stopCoords[0].latitude,
            lng: stopCoords[0].longitude,
          };

          const destination = {
            lat: stopCoords[stopCoords.length - 1].latitude,
            lng: stopCoords[stopCoords.length - 1].longitude,
          };

          const intermediates = stopCoords.slice(1, -1).map((stop) => ({
            location: {
              lat: stop.latitude,
              lng: stop.longitude,
            },
            via: true,
          }));

          const request = {
            origin,
            destination,
            intermediates,
            travelMode: "DRIVING",
            fields: ["path", "distanceMeters", "durationMillis"],
            polylineQuality: "HIGH_QUALITY",
            optimizeWaypointOrder: false,
          };

          const result = await GoogleRoute.computeRoutes(request);

          if (!result.routes || result.routes.length === 0) {
            throw new Error("Google Routes returned no route.");
          }

          const route = result.routes[0];

          const roadPath = (route.path || []).map((point) => ({
            latitude: point.lat,
            longitude: point.lng,
          }));

          if (roadPath.length < 2) {
            throw new Error("Google Routes returned an empty road path.");
          }

          const totalMeters = route.distanceMeters || 0;
          const totalSeconds = Math.round((route.durationMillis || 0) / 1000);

          const distanceKm = (totalMeters / 1000).toFixed(1) + " km";

          const hours = Math.floor(totalSeconds / 3600);
          const minutes = Math.round((totalSeconds % 3600) / 60);

          const durationText =
            hours > 0 ? `${hours}h ${minutes}m` : `${minutes} mins`;

          if (!isMounted) return;

          setPreviewRoute({
            id: "preview-route",
            name: `${originCity} → ${destinationCity}`,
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

          if (!isMounted) return;

          /*
           * Final fallback:
           * Show the selected points so the map
           * does not become completely empty.
           *
           * This is NOT a road route.
           */
          setPreviewRoute({
            id: "preview-route",
            name: `${originCity} → ${destinationCity}`,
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
      })
      .catch((error) => {
        console.error("Google Maps / Routes library failed:", error);

        if (!isMounted) return;

        setPreviewRoute(null);

        setRouteStats({
          distance: null,
          duration: null,
          loading: false,
        });
      });

    return () => {
      isMounted = false;
    };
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
      {/* Top sticky nav bar */}
      <div className="owner-nav-bar">
        <div className="owner-nav-title-container">
          <Compass
            size={20}
            className="owner-nav-icon"
            style={{ color: "#3b82f6" }}
          />
          <span className="owner-nav-title">OmniBus Tracker</span>
          <span className="owner-nav-badge">Owner Portal</span>
        </div>
        <button onClick={() => navigate("/")} className="owner-nav-back-btn">
          <ArrowLeft size={14} /> Passenger Map
        </button>
      </div>

      {/* Main Content Area: Split 2-Column Desktop View */}
      <div
        className={`owner-main-content ${
          ownerLoggedIn ? "owner-authenticated" : "owner-unauthenticated"
        }`}
      >
        {/* Left Column: Owner Dashboard / Form */}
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

        {/* Only show the map after authentication */}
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

            {pathData.stops.length > 0 && (
              <div className="route-stops-bar">
                {pathData.stops.map((stop, idx) => (
                  <React.Fragment key={idx}>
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

            <div className="owner-map-wrapper">
              <BusMap buses={ownerBusForMap} selectedRoute={previewRoute} />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
