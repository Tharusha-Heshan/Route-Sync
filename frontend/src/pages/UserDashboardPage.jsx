import React, { useState, useEffect, useMemo, useRef } from "react";
import { loadGoogleMaps } from "../lib/loadGoogleMaps";
import BusMap from "../components/BusMap";
import { useWebSocket } from "../hooks/useWebSocket";
import { useNavigate } from "react-router-dom";
import {
  Bus,
  MapPin,
  Navigation,
  ArrowLeftRight,
  X,
  Radio,
  Gauge,
  Compass,
} from "lucide-react";
import "./UserDashboardPage.css";

export default function UserDashboard() {
  const navigate = useNavigate();

  const { buses } = useWebSocket();
  const [selectedRoute, setSelectedRoute] = useState(null);
  const [registeredBuses, setRegisteredBuses] = useState([]);
  const [originQuery, setOriginQuery] = useState("");
  const [destQuery, setDestQuery] = useState("");

  const [selectedOrigin, setSelectedOrigin] = useState("");
  const [selectedDest, setSelectedDest] = useState("");

  const [showOriginMenu, setShowOriginMenu] = useState(false);
  const [showDestMenu, setShowDestMenu] = useState(false);

  const [focusedBusId, setFocusedBusId] = useState(null);

  const originInputRef = useRef(null);
  const destInputRef = useRef(null);

  useEffect(() => {
    let isMounted = true;

    async function loadData() {
      try {
        const response = await fetch("/api/buses/active");

        if (response.ok) {
          const busesData = await response.json();

          if (isMounted) {
            setRegisteredBuses(busesData || []);
          }
        }
      } catch (err) {
        console.warn("Failed to load active buses:", err);
      }
    }

    loadData();

    const interval = setInterval(loadData, 5000);

    return () => {
      isMounted = false;
      clearInterval(interval);
    };
  }, []);

  // 2. Extract unique origin and destination city names from registered routes & buses
  const availableOrigins = useMemo(() => {
    const set = new Set();

    registeredBuses.forEach((bus) => {
      const city = bus.originLocation?.cityName;

      if (city) {
        set.add(city);
      }
    });

    return Array.from(set).sort();
  }, [registeredBuses]);

  const availableDestinations = useMemo(() => {
    const set = new Set();

    registeredBuses.forEach((bus) => {
      const city = bus.destinationLocation?.cityName;

      if (city) {
        set.add(city);
      }
    });

    return Array.from(set).sort();
  }, [registeredBuses]);

  // Filtered dropdown suggestions based on input query
  const filteredOrigins = useMemo(() => {
    if (!originQuery.trim()) return availableOrigins;
    return availableOrigins.filter((city) =>
      city.toLowerCase().includes(originQuery.toLowerCase())
    );
  }, [availableOrigins, originQuery]);

  const filteredDestinations = useMemo(() => {
    if (!destQuery.trim()) return availableDestinations;
    return availableDestinations.filter((city) =>
      city.toLowerCase().includes(destQuery.toLowerCase())
    );
  }, [availableDestinations, destQuery]);

  // 4. Filter active live buses on the selected route (or show all active buses if no route selected)
  const filteredBuses = useMemo(() => {
    return buses.filter((bus) => {
      if (bus.active === false) {
        return false;
      }

      const dbBus = registeredBuses.find(
        (registeredBus) => registeredBus.id === bus.id
      );

      if (!dbBus) {
        return false;
      }

      const origin = dbBus.originLocation?.cityName?.toLowerCase() || "";

      const destination =
        dbBus.destinationLocation?.cityName?.toLowerCase() || "";

      const originFilter = selectedOrigin.toLowerCase();
      const destinationFilter = selectedDest.toLowerCase();

      if (originFilter && destinationFilter) {
        return (
          origin.includes(originFilter) &&
          destination.includes(destinationFilter)
        );
      }

      if (originFilter) {
        return origin.includes(originFilter);
      }

      if (destinationFilter) {
        return destination.includes(destinationFilter);
      }

      return true;
    });
  }, [buses, registeredBuses, selectedOrigin, selectedDest]);

  useEffect(() => {
    let isMounted = true;

    if (!focusedBusId) {
      setSelectedRoute(null);
      return;
    }

    const selectedBus = registeredBuses.find((bus) => bus.id === focusedBusId);

    if (!selectedBus) {
      setSelectedRoute(null);
      return;
    }

    const origin = selectedBus.originLocation;
    const destination = selectedBus.destinationLocation;
    const waypoints = selectedBus.waypoints || [];

    if (!origin || !destination) {
      console.warn("Selected bus has no complete route definition.");
      setSelectedRoute(null);
      return;
    }

    const routePoints = [
      origin,

      ...[...waypoints]
        .sort((a, b) => a.orderIndex - b.orderIndex)
        .map((waypoint) => waypoint.location)
        .filter(Boolean),

      destination,
    ];

    async function generateRoute() {
      try {
        const googleMaps = await loadGoogleMaps();

        if (!isMounted) return;

        const { Route: GoogleRoute } = await googleMaps.importLibrary("routes");

        const originPoint = routePoints[0];
        const destinationPoint = routePoints[routePoints.length - 1];

        const intermediates = routePoints.slice(1, -1).map((point) => ({
          location: {
            lat: point.latitude,
            lng: point.longitude,
          },
          via: true,
        }));

        const result = await GoogleRoute.computeRoutes({
          origin: {
            lat: originPoint.latitude,
            lng: originPoint.longitude,
          },

          destination: {
            lat: destinationPoint.latitude,
            lng: destinationPoint.longitude,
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

        const roadPath = (route.path || []).map((point) => ({
          latitude: point.lat,
          longitude: point.lng,
        }));

        const stopMarkers = routePoints.map((point, index) => ({
          lat: point.latitude,
          lng: point.longitude,
          name: point.cityName || point.placeName || `Stop ${index + 1}`,

          type:
            index === 0
              ? "origin"
              : index === routePoints.length - 1
              ? "destination"
              : "intermediate",
        }));

        if (!isMounted) return;

        setSelectedRoute({
          id: selectedBus.id,
          name:
            `${origin.cityName || origin.placeName} → ` +
            `${destination.cityName || destination.placeName}`,

          color: "#3b82f6",

          path: roadPath,

          stopMarkers,
        });
      } catch (error) {
        console.error("Failed to generate route for selected bus:", error);

        if (isMounted) {
          setSelectedRoute(null);
        }
      }
    }

    generateRoute();

    return () => {
      isMounted = false;
    };
  }, [focusedBusId, registeredBuses]);

  // Handle City Selection
  const handleSelectOrigin = (city) => {
    setSelectedOrigin(city);
    setOriginQuery(city);
    setShowOriginMenu(false);
  };

  const handleSelectDest = (city) => {
    setSelectedDest(city);
    setDestQuery(city);
    setShowDestMenu(false);
  };

  // Swap Origin and Destination
  const handleSwap = () => {
    const tempOrig = selectedOrigin;
    const tempQuery = originQuery;

    setSelectedOrigin(selectedDest);
    setOriginQuery(destQuery);

    setSelectedDest(tempOrig);
    setDestQuery(tempQuery);
  };

  // Clear filters
  const handleClear = () => {
    setSelectedOrigin("");
    setSelectedDest("");
    setOriginQuery("");
    setDestQuery("");
    setFocusedBusId(null);
  };

  return (
    <div className="user-dashboard-container">
      {/* Floating Top Route Search Bar */}
      <div className="user-search-header">
        <div className="user-search-inputs-row">
          {/* Start City / Origin Dropdown */}
          <div className="user-city-dropdown-wrapper">
            <div className="user-city-input-box">
              <MapPin size={16} color="#3b82f6" />
              <input
                ref={originInputRef}
                type="text"
                value={originQuery}
                onChange={(e) => {
                  setOriginQuery(e.target.value);
                  setSelectedOrigin("");
                  setShowOriginMenu(true);
                }}
                onFocus={() => setShowOriginMenu(true)}
                placeholder="Start City / Origin..."
                className="user-city-input"
              />
              {originQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setOriginQuery("");
                    setSelectedOrigin("");
                  }}
                  style={{
                    background: "transparent",
                    border: "none",
                    color: "#64748b",
                    cursor: "pointer",
                  }}
                >
                  <X size={14} />
                </button>
              )}
            </div>

            {showOriginMenu && (
              <div className="user-dropdown-menu">
                {filteredOrigins.length > 0 ? (
                  filteredOrigins.map((city, idx) => (
                    <div
                      key={idx}
                      className={`user-dropdown-item ${
                        selectedOrigin === city ? "active" : ""
                      }`}
                      onClick={() => handleSelectOrigin(city)}
                    >
                      <MapPin size={14} color="#3b82f6" />
                      <span>{city}</span>
                    </div>
                  ))
                ) : (
                  <div className="user-dropdown-empty">
                    No matching start cities
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Swap Button */}
          <button
            type="button"
            onClick={handleSwap}
            title="Swap Origin and Destination"
            className="user-swap-btn"
          >
            <ArrowLeftRight size={15} />
          </button>

          {/* Destination City Dropdown */}
          <div className="user-city-dropdown-wrapper">
            <div className="user-city-input-box">
              <Navigation size={16} color="#ec4899" />
              <input
                ref={destInputRef}
                type="text"
                value={destQuery}
                onChange={(e) => {
                  setDestQuery(e.target.value);
                  setSelectedDest("");
                  setShowDestMenu(true);
                }}
                onFocus={() => setShowDestMenu(true)}
                placeholder="Destination City..."
                className="user-city-input"
              />
              {destQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setDestQuery("");
                    setSelectedDest("");
                  }}
                  style={{
                    background: "transparent",
                    border: "none",
                    color: "#64748b",
                    cursor: "pointer",
                  }}
                >
                  <X size={14} />
                </button>
              )}
            </div>

            {showDestMenu && (
              <div className="user-dropdown-menu">
                {filteredDestinations.length > 0 ? (
                  filteredDestinations.map((city, idx) => (
                    <div
                      key={idx}
                      className={`user-dropdown-item ${
                        selectedDest === city ? "active" : ""
                      }`}
                      onClick={() => handleSelectDest(city)}
                    >
                      <Navigation size={14} color="#ec4899" />
                      <span>{city}</span>
                    </div>
                  ))
                ) : (
                  <div className="user-dropdown-empty">
                    No matching destination cities
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Route Status Summary & Clear Filter Bar */}
        {(selectedOrigin || selectedDest) && (
          <div className="user-route-status-bar">
            <div className="user-route-info-badge">
              <Compass size={14} color="#3b82f6" />
              <span>
                {selectedOrigin || "Any"} → {selectedDest || "Any"}
              </span>
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
              <div className="user-route-live-count">
                <Radio size={12} className="pulse" />
                <span>
                  {filteredBuses.length} Live{" "}
                  {filteredBuses.length === 1 ? "Bus" : "Buses"}
                </span>
              </div>

              <button
                type="button"
                onClick={handleClear}
                className="user-clear-filter-btn"
              >
                <X size={12} /> Clear Filter
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Floating Active Buses Panel */}
      <div className="user-active-buses-panel">
        <div className="user-panel-header">
          <div className="user-panel-title">
            <Bus size={18} color="#3b82f6" />
            <span>Active Buses</span>
          </div>
          <span className="user-panel-badge">
            {filteredBuses.length} online
          </span>
        </div>

        <div className="user-buses-list">
          {filteredBuses.length > 0 ? (
            filteredBuses.map((bus) => {
              const dbBus = registeredBuses.find((rb) => rb.id === bus.id);
              const originName = dbBus?.originLocation?.cityName || "Origin";
              const destName = dbBus?.destinationLocation?.cityName || "Dest";

              return (
                <div
                  key={bus.id}
                  className="user-bus-card"
                  onClick={() => setFocusedBusId(bus.id)}
                  style={{
                    borderColor:
                      focusedBusId === bus.id
                        ? "#3b82f6"
                        : "rgba(255, 255, 255, 0.08)",
                  }}
                >
                  <div className="user-bus-card-top">
                    <span className="user-bus-plate">
                      <Bus size={15} color="#38bdf8" />
                      {bus.plateNumber || dbBus?.plateNumber || bus.id}
                    </span>
                    <span className="user-bus-route-tag">
                      Route {bus.routeNumber || dbBus?.routeNumber || "01"}
                    </span>
                  </div>

                  <div style={{ fontSize: "0.78rem", color: "#cbd5e1" }}>
                    {originName} → {destName}
                  </div>

                  <div className="user-bus-card-bottom">
                    <div className="user-bus-status-indicator">
                      <div className="user-pulse-dot" />
                      <span>Tracking Live</span>
                    </div>

                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "4px",
                      }}
                    >
                      <Gauge size={13} color="#94a3b8" />
                      <span>{Math.round(bus.speed || 0)} km/h</span>
                    </div>
                  </div>
                </div>
              );
            })
          ) : (
            <div className="user-buses-empty">
              <Radio size={28} color="#475569" />
              <div>No active buses found</div>
              <div style={{ fontSize: "0.75rem", color: "#475569" }}>
                {selectedOrigin || selectedDest
                  ? "No buses are currently sharing GPS on this route."
                  : "No buses are currently registered and sharing GPS."}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Main Google Map */}
      <BusMap
        buses={filteredBuses}
        selectedRoute={selectedRoute}
        closestBusId={focusedBusId}
      />

      {/* Owner Portal Navigation */}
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
