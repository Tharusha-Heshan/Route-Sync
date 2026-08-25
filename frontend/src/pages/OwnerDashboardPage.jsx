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
  const [previewRoute, setPreviewRoute] = useState(null);
  const [routeStats, setRouteStats] = useState({
    distance: null,
    duration: null,
    loading: false,
  });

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

    setRouteStats((prev) => ({
      ...prev,
      loading: true,
    }));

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

    loadGoogleMaps()
      .then(async (googleMaps) => {
        if (!isMounted) return;

        const stopMarkers = [
          {
            lat: stopCoords[0].latitude,
            lng: stopCoords[0].longitude,
            name: stopCoords[0].name,
            type: "origin",
          },
          {
            lat: stopCoords[stopCoords.length - 1].latitude,
            lng: stopCoords[stopCoords.length - 1].longitude,
            name: stopCoords[stopCoords.length - 1].name,
            type: "destination",
          },
        ];

        const directionsService = new googleMaps.DirectionsService();

        const origin = new googleMaps.LatLng(
          stopCoords[0].latitude,
          stopCoords[0].longitude
        );

        const destination = new googleMaps.LatLng(
          stopCoords[stopCoords.length - 1].latitude,
          stopCoords[stopCoords.length - 1].longitude
        );

        const waypoints = stopCoords.slice(1, -1).map((stop) => ({
          location: new googleMaps.LatLng(stop.latitude, stop.longitude),
          stopover: true,
        }));

        directionsService.route(
          {
            origin,
            destination,
            waypoints,
            travelMode: googleMaps.TravelMode.DRIVING,
          },
          async (result, status) => {
            if (!isMounted) return;

            if (
              status === "OK" &&
              result &&
              result.routes &&
              result.routes[0]
            ) {
              const route = result.routes[0];

              const overviewPath = route.overview_path.map((point) => ({
                latitude: point.lat(),
                longitude: point.lng(),
              }));

              let totalMeters = 0;
              let totalSeconds = 0;

              route.legs.forEach((leg) => {
                totalMeters += leg.distance?.value || 0;
                totalSeconds += leg.duration?.value || 0;
              });

              const distanceKm = (totalMeters / 1000).toFixed(1) + " km";

              const hrs = Math.floor(totalSeconds / 3600);
              const mins = Math.round((totalSeconds % 3600) / 60);

              const durationText =
                hrs > 0 ? `${hrs}h ${mins}m` : `${mins} mins`;

              setPreviewRoute({
                id: "preview-route",
                name: `${originCity} → ${destinationCity}`,
                color: "#3b82f6",
                path: overviewPath,
                stopMarkers,
              });

              setRouteStats({
                distance: distanceKm,
                duration: durationText,
                loading: false,
              });
            } else {
              console.warn(
                "Google Directions API failed:",
                status,
                "Using OSRM fallback..."
              );

              try {
                const osrmWaypoints = stopCoords
                  .map((stop) => `${stop.longitude},${stop.latitude}`)
                  .join(";");

                const osrmUrl =
                  `https://router.project-osrm.org/route/v1/driving/` +
                  `${osrmWaypoints}?overview=full&geometries=geojson`;

                const response = await fetch(osrmUrl);
                const data = await response.json();

                if (data && data.routes && data.routes[0]) {
                  const route = data.routes[0];

                  const roadPath = route.geometry.coordinates.map((coord) => ({
                    latitude: coord[1],
                    longitude: coord[0],
                  }));

                  const distanceKm = (route.distance / 1000).toFixed(1) + " km";

                  const hrs = Math.floor(route.duration / 3600);

                  const mins = Math.round((route.duration % 3600) / 60);

                  const durationText =
                    hrs > 0 ? `${hrs}h ${mins}m` : `${mins} mins`;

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

                  return;
                }
              } catch (error) {
                console.error("OSRM route fetch failed:", error);
              }

              // Final fallback:
              // connect the exact selected locations directly.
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
          }
        );
      })
      .catch((error) => {
        console.warn("Google Maps SDK error for path preview:", error);

        if (isMounted) {
          setRouteStats({
            distance: null,
            duration: null,
            loading: false,
          });
        }
      });

    return () => {
      isMounted = false;
    };
  }, [pathData]);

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
      <div className="owner-main-content">
        {/* Left Column: Owner Dashboard / Form */}
        <div className="owner-left-column">
          <OwnerDashboardPanel
            key={refreshTrigger}
            onRegistered={handleOwnerRegistered}
            onDataDeleted={handleDataReset}
            onPathChange={handlePathChange}
          />
        </div>

        {/* Right Column: Real-time Live Google Map Route Preview */}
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
                  />{" "}
                  Calculating road path...
                </span>
              )}
              {!routeStats.loading && routeStats.distance && (
                <span className="route-stat-badge distance">
                  <Route size={12} /> {routeStats.distance}
                </span>
              )}
              {!routeStats.loading && routeStats.duration && (
                <span className="route-stat-badge duration">
                  <Clock size={12} /> {routeStats.duration}
                </span>
              )}
              {pathData.stops.length >= 2 && (
                <span className="route-preview-badge">
                  {pathData.stops.length} stops active
                </span>
              )}
            </div>
          </div>

          {/* Connected stops pill bar */}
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

          {/* Map Viewport Container */}
          <div className="owner-map-wrapper">
            <BusMap buses={[]} selectedRoute={previewRoute} />
          </div>
        </div>
      </div>
    </div>
  );
}
