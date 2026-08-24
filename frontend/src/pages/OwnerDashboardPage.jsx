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

  // Geocoding Fallback if Directions API is unavailable or returns an error
  const fallbackGeocodeRoute = (
    googleMaps,
    stops,
    originCity,
    destinationCity,
    isMounted
  ) => {
    const geocoder = new googleMaps.Geocoder();
    const coordsPromises = stops.map((city) => {
      return new Promise((resolve) => {
        geocoder.geocode(
          {
            address: city + ", Sri Lanka",
            componentRestrictions: { country: "LK" },
          },
          (results, status) => {
            if (status === "OK" && results && results[0]) {
              const loc = results[0].geometry.location;
              resolve({
                latitude: loc.lat(),
                longitude: loc.lng(),
                name: city,
              });
            } else {
              // Fallback attempt to fetch from backend city coordinates
              fetch(`/api/buses/cities?query=${encodeURIComponent(city)}`)
                .then((r) => r.json())
                .then((data) => {
                  if (data && data[0] && data[0].latitude) {
                    resolve({
                      latitude: data[0].latitude,
                      longitude: data[0].longitude,
                      name: city,
                    });
                  } else {
                    resolve(null);
                  }
                })
                .catch(() => resolve(null));
            }
          }
        );
      });
    });

    Promise.all(coordsPromises).then((points) => {
      if (!isMounted) return;
      const validPoints = points.filter(Boolean);
      if (validPoints.length >= 2) {
        setPreviewRoute({
          id: "preview-route",
          name: `${originCity} → ${destinationCity}`,
          color: "#3b82f6",
          path: validPoints,
        });
      } else {
        setPreviewRoute(null);
      }
      setRouteStats({ distance: null, duration: null, loading: false });
    });
  };

  useEffect(() => {
    let isMounted = true;
    const { originCity, destinationCity, stops } = pathData;

    if (!stops || stops.length < 2) {
      setPreviewRoute(null);
      setRouteStats({ distance: null, duration: null, loading: false });
      return;
    }

    setRouteStats((prev) => ({ ...prev, loading: true }));

    loadGoogleMaps()
      .then(async (googleMaps) => {
        if (!isMounted) return;

        const geocoder = new googleMaps.Geocoder();

        // 1. Geocode all stop city names to exact LatLng coordinates first
        const coordPromises = stops.map((stop) => {
          return new Promise((resolve) => {
            if (!stop || !stop.trim()) return resolve(null);

            const parts = stop.split(",").map((p) => p.trim());
            const cleanQuery =
              parts.length > 3
                ? `${parts[0]}, ${parts[parts.length - 3]}, Sri Lanka`
                : stop.toLowerCase().includes("sri lanka")
                ? stop
                : `${stop}, Sri Lanka`;

            geocoder.geocode(
              { address: cleanQuery, componentRestrictions: { country: "LK" } },
              (results, status) => {
                if (status === "OK" && results && results[0]) {
                  const loc = results[0].geometry.location;
                  resolve({
                    latitude: loc.lat(),
                    longitude: loc.lng(),
                    name: stop,
                  });
                } else {
                  fetch(
                    `/api/buses/cities?query=${encodeURIComponent(parts[0])}`
                  )
                    .then((r) => r.json())
                    .then((data) => {
                      if (data && data[0] && data[0].latitude) {
                        resolve({
                          latitude: data[0].latitude,
                          longitude: data[0].longitude,
                          name: stop,
                        });
                      } else {
                        resolve(null);
                      }
                    })
                    .catch(() => resolve(null));
                }
              }
            );
          });
        });

        const stopCoords = (await Promise.all(coordPromises)).filter(Boolean);

        if (!isMounted) return;

        if (stopCoords.length < 2) {
          setPreviewRoute(null);
          setRouteStats({ distance: null, duration: null, loading: false });
          return;
        }

        // Stop Markers for map display
        const stopMarkers = stopCoords.map((pt, idx) => ({
          lat: pt.latitude,
          lng: pt.longitude,
          name: pt.name,
          type:
            idx === 0
              ? "origin"
              : idx === stopCoords.length - 1
              ? "destination"
              : "waypoint",
        }));

        // 2. Query DirectionsService using LatLng objects for 100% accuracy
        const directionsService = new googleMaps.DirectionsService();
        const originLatLng = new googleMaps.LatLng(
          stopCoords[0].latitude,
          stopCoords[0].longitude
        );
        const destLatLng = new googleMaps.LatLng(
          stopCoords[stopCoords.length - 1].latitude,
          stopCoords[stopCoords.length - 1].longitude
        );
        const waypoints = stopCoords.slice(1, -1).map((pt) => ({
          location: new googleMaps.LatLng(pt.latitude, pt.longitude),
          stopover: true,
        }));

        directionsService.route(
          {
            origin: originLatLng,
            destination: destLatLng,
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
              const overviewPath = route.overview_path.map((pt) => ({
                latitude: pt.lat(),
                longitude: pt.lng(),
              }));

              let totalMeters = 0;
              let totalSeconds = 0;
              route.legs.forEach((leg) => {
                totalMeters += leg.distance ? leg.distance.value : 0;
                totalSeconds += leg.duration ? leg.duration.value : 0;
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
                "Google Directions API status:",
                status,
                "-> Fetching road path from OSRM router..."
              );

              // 3. Fallback to OSRM Road Router API if Google Directions API key doesn't have Directions enabled
              try {
                const osrmWaypoints = stopCoords
                  .map((pt) => `${pt.longitude},${pt.latitude}`)
                  .join(";");
                const osrmUrl = `https://router.project-osrm.org/route/v1/driving/${osrmWaypoints}?overview=full&geometries=geojson`;

                const res = await fetch(osrmUrl);
                const data = await res.json();

                if (data && data.routes && data.routes[0]) {
                  const route = data.routes[0];
                  const coords = route.geometry.coordinates; // [[lng, lat], ...]
                  const roadPath = coords.map((c) => ({
                    latitude: c[1],
                    longitude: c[0],
                  }));

                  const distKm = (route.distance / 1000).toFixed(1) + " km";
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
                    distance: distKm,
                    duration: durationText,
                    loading: false,
                  });
                  return;
                }
              } catch (osrmErr) {
                console.error("OSRM route fetch failed:", osrmErr);
              }

              setPreviewRoute({
                id: "preview-route",
                name: `${originCity} → ${destinationCity}`,
                color: "#3b82f6",
                path: stopCoords,
                stopMarkers,
              });
              setRouteStats({ distance: null, duration: null, loading: false });
            }
          }
        );
      })
      .catch((err) => {
        console.warn("Google Maps SDK error for path preview:", err);
        if (isMounted)
          setRouteStats({ distance: null, duration: null, loading: false });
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
                    {stop}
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
