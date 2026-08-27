import React, { useEffect, useRef, useState } from "react";
import { loadGoogleMaps } from "../lib/loadGoogleMaps";
import BusMap from "../components/BusMap";
import { useWebSocket } from "../hooks/useWebSocket";
import NominatimPlacePicker from "../components/NominatimPlacePicker";
import { useNavigate } from "react-router-dom";
import {
  Bus,
  MapPin,
  Navigation,
  ArrowLeftRight,
  X,
  Radio,
  Compass,
  LocateFixed,
  GripVertical,
} from "lucide-react";
import "./UserDashboardPage.css";

export default function UserDashboard() {
  const navigate = useNavigate();

  // Kept for the next stage where we identify usable buses.
  const { buses } = useWebSocket();

  const [selectedRoute, setSelectedRoute] = useState(null);

  // -------------------------------------------------
  // Passenger route state
  // -------------------------------------------------

  const [originLocation, setOriginLocation] = useState(null);
  const [destinationLocation, setDestinationLocation] = useState(null);

  const [originLat, setOriginLat] = useState("");
  const [originLng, setOriginLng] = useState("");

  const [destinationLat, setDestinationLat] = useState("");
  const [destinationLng, setDestinationLng] = useState("");

  const [middleStops, setMiddleStops] = useState([]);
  const [newMiddleLocation, setNewMiddleLocation] = useState(null);

  const [routeLoading, setRouteLoading] = useState(false);
  const [routeError, setRouteError] = useState(null);

  const [isRoutePanelOpen, setIsRoutePanelOpen] = useState(true);

  // Drag-and-drop refs for middle stops
  const dragItem = useRef(null);
  const dragOverItem = useRef(null);

  /*
   * -------------------------------------------------
   * CURRENT LOCATION
   * -------------------------------------------------
   */

  const handleUseCurrentLocation = () => {
    if (!navigator.geolocation) {
      setRouteError("Geolocation is not supported by this browser.");
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (position) => {
        const latitude = position.coords.latitude;
        const longitude = position.coords.longitude;

        const location = {
          placeId: "",
          placeName: "Current location",
          cityName: "",
          latitude,
          longitude,
        };

        setOriginLocation(location);
        setOriginLat(String(latitude));
        setOriginLng(String(longitude));

        setRouteError(null);
      },
      (error) => {
        console.error("Failed to get current location:", error);

        setRouteError(
          "Could not get your current location. Check location permission."
        );
      },
      {
        enableHighAccuracy: true,
        timeout: 10000,
        maximumAge: 30000,
      }
    );
  };

  /*
   * -------------------------------------------------
   * MANUAL ORIGIN COORDINATES
   * -------------------------------------------------
   */

  const handleOriginCoordinates = () => {
    const lat = Number(originLat);
    const lng = Number(originLng);

    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      setRouteError("Enter valid origin latitude and longitude.");
      return;
    }

    setOriginLocation({
      placeId: "",
      placeName: "Manual origin",
      cityName: "",
      latitude: lat,
      longitude: lng,
    });

    setRouteError(null);
  };

  /*
   * -------------------------------------------------
   * MANUAL DESTINATION COORDINATES
   * -------------------------------------------------
   */

  const handleDestinationCoordinates = () => {
    const lat = Number(destinationLat);
    const lng = Number(destinationLng);

    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      setRouteError("Enter valid destination latitude and longitude.");
      return;
    }

    setDestinationLocation({
      placeId: "",
      placeName: "Manual destination",
      cityName: "",
      latitude: lat,
      longitude: lng,
    });

    setRouteError(null);
  };

  /*
   * -------------------------------------------------
   * WAYPOINT MANAGEMENT
   * -------------------------------------------------
   */

  const handleAddMiddleStop = () => {
    if (!newMiddleLocation) {
      return;
    }

    setMiddleStops((prev) => [
      ...prev,
      {
        location: newMiddleLocation,
      },
    ]);

    setNewMiddleLocation(null);
  };

  const removeMiddleStop = (index) => {
    setMiddleStops((prev) => prev.filter((_, i) => i !== index));
  };

  const handleDragStart = (index) => {
    dragItem.current = index;
  };

  const handleDragEnter = (index) => {
    dragOverItem.current = index;
  };

  const handleDrop = () => {
    if (dragItem.current === null || dragOverItem.current === null) {
      return;
    }

    const updated = [...middleStops];

    const draggedItem = updated[dragItem.current];

    updated.splice(dragItem.current, 1);

    updated.splice(dragOverItem.current, 0, draggedItem);

    setMiddleStops(updated);

    dragItem.current = null;
    dragOverItem.current = null;
  };

  /*
   * -------------------------------------------------
   * SWAP
   * -------------------------------------------------
   */

  const handleSwap = () => {
    const oldOrigin = originLocation;
    const oldDestination = destinationLocation;

    setOriginLocation(oldDestination);
    setDestinationLocation(oldOrigin);

    setOriginLat(oldDestination ? String(oldDestination.latitude) : "");

    setOriginLng(oldDestination ? String(oldDestination.longitude) : "");

    setDestinationLat(oldOrigin ? String(oldOrigin.latitude) : "");

    setDestinationLng(oldOrigin ? String(oldOrigin.longitude) : "");
  };

  /*
   * -------------------------------------------------
   * CLEAR JOURNEY
   * -------------------------------------------------
   */

  const handleClear = () => {
    setOriginLocation(null);
    setDestinationLocation(null);

    setOriginLat("");
    setOriginLng("");

    setDestinationLat("");
    setDestinationLng("");

    setMiddleStops([]);
    setNewMiddleLocation(null);

    setSelectedRoute(null);
    setRouteError(null);
  };

  /*
   * -------------------------------------------------
   * GENERATE PASSENGER ROAD ROUTE
   * -------------------------------------------------
   *
   * IMPORTANT:
   * This route is generated ONLY on the client.
   *
   * Nothing is sent to the backend and nothing is saved.
   */

  useEffect(() => {
    let isMounted = true;

    if (!originLocation || !destinationLocation) {
      setSelectedRoute(null);
      setRouteLoading(false);
      return;
    }

    async function generateRoute() {
      try {
        setRouteLoading(true);
        setRouteError(null);

        const googleMaps = await loadGoogleMaps();

        if (!isMounted) {
          return;
        }

        const { Route: GoogleRoute } = await googleMaps.importLibrary("routes");

        /*
         * Build:

         * Origin
         *    ↓
         * Waypoint 1
         *    ↓
         * Waypoint 2
         *    ↓
         * Destination
         */
        const waypoints = [...middleStops]
          .map((stop) => stop.location || stop)
          .filter(Boolean);

        const routePoints = [originLocation, ...waypoints, destinationLocation];

        /*
         * Convert middle locations into
         * Google route intermediates.
         */
        const intermediates = routePoints.slice(1, -1).map((point) => ({
          location: {
            lat: Number(point.latitude),
            lng: Number(point.longitude),
          },
          via: true,
        }));

        /*
         * Ask Google for the road route.
         */
        const result = await GoogleRoute.computeRoutes({
          origin: {
            lat: Number(originLocation.latitude),
            lng: Number(originLocation.longitude),
          },

          destination: {
            lat: Number(destinationLocation.latitude),
            lng: Number(destinationLocation.longitude),
          },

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

        /*
         * Google's returned road geometry.
         */
        const roadPath = (route.path || []).map((point) => ({
          latitude: typeof point.lat === "function" ? point.lat() : point.lat,

          longitude: typeof point.lng === "function" ? point.lng() : point.lng,
        }));

        /*
         * Create markers for:
         * A = origin
         * 1, 2, 3... = waypoints
         * B = destination
         */
        const stopMarkers = routePoints.map((point, index) => ({
          lat: Number(point.latitude),
          lng: Number(point.longitude),

          name:
            point.placeName ||
            (index === 0
              ? "Starting point"
              : index === routePoints.length - 1
              ? "Destination"
              : `Waypoint ${index}`),

          type:
            index === 0
              ? "origin"
              : index === routePoints.length - 1
              ? "destination"
              : "waypoint",
        }));

        if (!isMounted) {
          return;
        }

        /*
         * Create the route object consumed
         * by BusMap.
         */
        setSelectedRoute({
          id: "user-route",

          name: `${originLocation.placeName || "Start"} → ${
            destinationLocation.placeName || "Destination"
          }`,

          color: "#3b82f6",

          path: roadPath,

          stopMarkers,

          distanceMeters: route.distanceMeters ?? null,

          durationMillis: route.durationMillis ?? null,
        });

        setRouteLoading(false);
      } catch (error) {
        console.error("Failed to generate passenger route:", error);

        if (isMounted) {
          setSelectedRoute(null);

          setRouteError(
            "Could not calculate a road route for these locations."
          );

          setRouteLoading(false);
        }
      }
    }

    generateRoute();

    return () => {
      isMounted = false;
    };
  }, [originLocation, destinationLocation, middleStops]);

  /*
   * -------------------------------------------------
   * RENDER
   * -------------------------------------------------
   */

  return (
    <div className="user-dashboard-container">
      {/* =============================================
          ROUTE PLANNER TOGGLE
          ============================================= */}

      <button
        type="button"
        onClick={() => setIsRoutePanelOpen((prev) => !prev)}
        className="user-route-panel-toggle"
      >
        <Compass size={16} />

        {isRoutePanelOpen ? "Hide Route Planner" : "Plan a Journey"}
      </button>

      {/* =============================================
          ROUTE PLANNER PANEL
          ============================================= */}

      {isRoutePanelOpen && (
        <div className="user-route-panel">
          {/* HEADER */}
          <div className="user-route-panel-header">
            <div>
              <div className="user-route-panel-title">Plan Your Journey</div>

              <div className="user-route-panel-subtitle">
                Choose where you start, add stops, and choose your destination.
              </div>
            </div>

            <button
              type="button"
              onClick={() => setIsRoutePanelOpen(false)}
              className="user-route-panel-close"
            >
              <X size={16} />
            </button>
          </div>

          {/* =========================================
              STARTING LOCATION
              ========================================= */}

          <div className="user-route-location-section">
            <label>Starting location</label>

            <NominatimPlacePicker
              value={originLocation}
              placeholder="Search starting location..."
              onSelect={(location) => {
                setOriginLocation(location);

                setOriginLat(String(location.latitude));

                setOriginLng(String(location.longitude));

                setRouteError(null);
              }}
            />

            <button
              type="button"
              onClick={handleUseCurrentLocation}
              className="user-current-location-btn"
            >
              <LocateFixed size={14} />
              Use my current location
            </button>

            <div className="user-coordinate-row">
              <input
                type="number"
                step="any"
                value={originLat}
                onChange={(e) => setOriginLat(e.target.value)}
                placeholder="Latitude"
                className="user-coordinate-input"
              />

              <input
                type="number"
                step="any"
                value={originLng}
                onChange={(e) => setOriginLng(e.target.value)}
                placeholder="Longitude"
                className="user-coordinate-input"
              />

              <button
                type="button"
                onClick={handleOriginCoordinates}
                className="user-coordinate-btn"
              >
                Use
              </button>
            </div>
          </div>

          {/* =========================================
              MIDDLE LOCATIONS
              ========================================= */}

          <div className="user-route-waypoints-section">
            <div className="user-route-section-title">Middle locations</div>

            <div className="user-route-section-subtitle">
              Add places you want your journey to pass through.
            </div>

            <NominatimPlacePicker
              value={newMiddleLocation}
              placeholder="Search a location to add..."
              onSelect={setNewMiddleLocation}
            />

            <button
              type="button"
              onClick={handleAddMiddleStop}
              disabled={!newMiddleLocation}
              className="user-add-waypoint-btn"
            >
              Add Location
            </button>

            {middleStops.length > 0 ? (
              <div className="user-waypoints-list">
                {middleStops.map((stop, index) => (
                  <div
                    key={index}
                    draggable
                    onDragStart={() => handleDragStart(index)}
                    onDragEnter={() => handleDragEnter(index)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={handleDrop}
                    className="user-waypoint-item"
                  >
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 10,
                        minWidth: 0,
                      }}
                    >
                      <GripVertical size={14} color="#64748b" />

                      <div
                        style={{
                          minWidth: 0,
                        }}
                      >
                        <strong
                          style={{
                            display: "block",
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                          }}
                        >
                          {stop.location?.placeName ||
                            stop.location?.cityName ||
                            `Location ${index + 1}`}
                        </strong>

                        <span>Stop {index + 1}</span>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => removeMiddleStop(index)}
                      className="user-waypoint-remove-btn"
                    >
                      <X size={14} />
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <div className="user-waypoints-empty">
                No middle locations added.
              </div>
            )}
          </div>

          {/* =========================================
              DESTINATION
              ========================================= */}

          <div className="user-route-location-section">
            <label>Destination</label>

            <NominatimPlacePicker
              value={destinationLocation}
              placeholder="Search destination..."
              onSelect={(location) => {
                setDestinationLocation(location);

                setDestinationLat(String(location.latitude));

                setDestinationLng(String(location.longitude));

                setRouteError(null);
              }}
            />

            <div className="user-coordinate-row">
              <input
                type="number"
                step="any"
                value={destinationLat}
                onChange={(e) => setDestinationLat(e.target.value)}
                placeholder="Latitude"
                className="user-coordinate-input"
              />

              <input
                type="number"
                step="any"
                value={destinationLng}
                onChange={(e) => setDestinationLng(e.target.value)}
                placeholder="Longitude"
                className="user-coordinate-input"
              />

              <button
                type="button"
                onClick={handleDestinationCoordinates}
                className="user-coordinate-btn"
              >
                Use
              </button>
            </div>
          </div>

          {/* =========================================
              SWAP
              ========================================= */}

          <button type="button" onClick={handleSwap} className="user-swap-btn">
            <ArrowLeftRight size={15} />
            Swap
          </button>

          {/* =========================================
              LOADING / ERROR
              ========================================= */}

          {routeLoading && (
            <div className="user-route-loading">Calculating road route...</div>
          )}

          {routeError && <div className="user-route-error">{routeError}</div>}

          {/* =========================================
              ROUTE STATUS
              ========================================= */}

          {selectedRoute && (
            <div className="user-route-status-bar">
              <div className="user-route-info-badge">
                <Compass size={14} />

                <span>
                  {originLocation?.placeName || "Start"}

                  {" → "}

                  {destinationLocation?.placeName || "Destination"}
                </span>
              </div>

              <button
                type="button"
                onClick={handleClear}
                className="user-clear-filter-btn"
              >
                <X size={12} />
                Clear
              </button>
            </div>
          )}
        </div>
      )}

      {/* =============================================
          MAIN MAP
          ============================================= */}

      <BusMap buses={[]} selectedRoute={selectedRoute} />

      {/* =============================================
          OWNER PORTAL
          ============================================= */}

      <button
        onClick={() => navigate("/owner")}
        className="user-owner-portal-btn"
      >
        <Bus size={16} color="#34d399" />
        Bus Owner Portal
      </button>
    </div>
  );
}
