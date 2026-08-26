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

  const originInputRef = useRef(null);
  const destInputRef = useRef(null);

  const [availableOrigins, setAvailableOrigins] = useState([]);
  const [availableDestinations, setAvailableDestinations] = useState([]);

  useEffect(() => {
    let isMounted = true;

    async function loadCities() {
      try {
        const [originsResponse, destinationsResponse] = await Promise.all([
          fetch("/api/buses/origins"),
          fetch("/api/buses/destinations"),
        ]);

        if (originsResponse.ok && destinationsResponse.ok && isMounted) {
          const origins = await originsResponse.json();
          const destinations = await destinationsResponse.json();

          setAvailableOrigins(origins || []);
          setAvailableDestinations(destinations || []);
        }
      } catch (error) {
        console.warn("Failed to load available cities:", error);
      }
    }

    loadCities();

    return () => {
      isMounted = false;
    };
  }, []);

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

  const liveBusesForSelectedRoute = useMemo(() => {
    if (!registeredBuses.length) {
      return [];
    }

    const matchingIds = new Set(registeredBuses.map((bus) => bus.id));

    return buses.filter(
      (bus) => bus.active !== false && matchingIds.has(bus.id)
    );
  }, [buses, registeredBuses]);

  useEffect(() => {
    let isMounted = true;

    setSelectedRoute(null);

    if (!selectedOrigin || !selectedDest) {
      return;
    }

    async function searchAndGenerateRoutes() {
      try {
        const response = await fetch(
          `/api/buses/search?origin=${encodeURIComponent(
            selectedOrigin
          )}&destination=${encodeURIComponent(selectedDest)}`
        );

        if (!response.ok) {
          throw new Error(`Bus search failed with status ${response.status}`);
        }

        const busesForRoute = await response.json();

        if (!isMounted) return;

        setRegisteredBuses(busesForRoute || []);

        if (!busesForRoute || busesForRoute.length === 0) {
          setSelectedRoute(null);
          return;
        }

        const googleMaps = await loadGoogleMaps();

        if (!isMounted) return;

        const { Route: GoogleRoute } = await googleMaps.importLibrary("routes");

        /*
         * Generate the route for the first matching bus.
         *
         * Later, if multiple buses have different waypoint
         * definitions, we can display multiple route lines.
         */
        const bus = busesForRoute[0];

        const origin = bus.originLocation;
        const destination = bus.destinationLocation;

        const waypoints = [...(bus.waypoints || [])]
          .sort((a, b) => a.orderIndex - b.orderIndex)
          .map((waypoint) => waypoint.location)
          .filter(Boolean);

        const routePoints = [origin, ...waypoints, destination];

        const intermediates = routePoints.slice(1, -1).map((point) => ({
          location: {
            lat: point.latitude,
            lng: point.longitude,
          },
          via: true,
        }));

        const result = await GoogleRoute.computeRoutes({
          origin: {
            lat: origin.latitude,
            lng: origin.longitude,
          },

          destination: {
            lat: destination.latitude,
            lng: destination.longitude,
          },

          intermediates,

          travelMode: "DRIVING",

          fields: ["path", "distanceMeters", "durationMillis"],

          polylineQuality: "HIGH_QUALITY",

          optimizeWaypointOrder: false,
        });

        if (!result.routes || result.routes.length === 0) {
          throw new Error("Google Routes returned no route.");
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
          id: bus.id,
          name: `${selectedOrigin} → ${selectedDest}`,
          color: "#3b82f6",
          path: roadPath,
          stopMarkers,
        });
      } catch (error) {
        console.error("Failed to search/generate route:", error);

        if (isMounted) {
          setRegisteredBuses([]);
          setSelectedRoute(null);
        }
      }
    }

    searchAndGenerateRoutes();

    return () => {
      isMounted = false;
    };
  }, [selectedOrigin, selectedDest]);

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

    setOriginQuery("");
    setSelectedOrigin("");
    setRegisteredBuses([]);
    setSelectedRoute(null);

    setDestQuery("");
    setSelectedDest("");
    setRegisteredBuses([]);
    setSelectedRoute(null);
  };

  const handleClear = () => {
    setSelectedOrigin("");
    setSelectedDest("");
    setOriginQuery("");
    setDestQuery("");
    setRegisteredBuses([]);
    setSelectedRoute(null);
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
                  {liveBusesForSelectedRoute.length} Live{" "}
                  {liveBusesForSelectedRoute.length === 1 ? "Bus" : "Buses"}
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

      {/* Main Google Map */}
      <BusMap buses={liveBusesForSelectedRoute} selectedRoute={selectedRoute} />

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
