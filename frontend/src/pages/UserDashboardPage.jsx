import React, { useEffect, useMemo, useRef, useState } from "react";
import { loadGoogleMaps } from "../lib/loadGoogleMaps";
import { decodePolyline } from "../lib/routeDirections";
import BusMap from "../components/common/BusMap";
import { useWebSocket } from "../hooks/useWebSocket";
import { useNavigate } from "react-router-dom";
import { Bus, Compass, X, Hexagon, Sliders } from "lucide-react";

import BusSearchTab from "../components/user/BusSearchTab";
import LiveTrackingCard from "../components/user/LiveTrackingCard";
import JourneyPlannerTab from "../components/user/JourneyPlannerTab";
import { computeH3CellsForPath, computeMultiLevelH3Layers } from "../lib/h3Transit";
import "./UserDashboardPage.css";

function haversineDistanceMeters(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const toRadians = (degrees) => (degrees * Math.PI) / 180;
  const dLat = toRadians(lat2 - lat1);
  const dLng = toRadians(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(lat1)) *
      Math.cos(toRadians(lat2)) *
      Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export default function UserDashboard() {
  const navigate = useNavigate();

  const [debugRouteConnection, setDebugRouteConnection] = useState(null);
  const { buses, status } = useWebSocket();

  // Panel & Tab State
  const [isRoutePanelOpen, setIsRoutePanelOpen] = useState(true);
  const [activeTab, setActiveTab] = useState("bus");

  // Route State
  const [selectedRoute, setSelectedRoute] = useState(null);
  const [routeLoading, setRouteLoading] = useState(false);
  const [routeError, setRouteError] = useState(null);
  const [showH3Hexagons, setShowH3Hexagons] = useState(true);
  const [devMode, setDevMode] = useState(false);

  // Compute multi-level H3 hexagons (dist0, dist1, dist2) for the currently selected route
  const h3Layers = useMemo(() => {
    if (!selectedRoute?.path || selectedRoute.path.length === 0) {
      return null;
    }
    const baseCells = computeH3CellsForPath(selectedRoute.path, 9);
    return computeMultiLevelH3Layers(baseCells);
  }, [selectedRoute?.path]);

  // Registered Bus Search State
  const [busOriginQuery, setBusOriginQuery] = useState("");
  const [busDestinationQuery, setBusDestinationQuery] = useState("");
  const [selectedBusOrigin, setSelectedBusOrigin] = useState("");
  const [selectedBusDestination, setSelectedBusDestination] = useState("");
  const [availableBusOrigins, setAvailableBusOrigins] = useState([]);
  const [availableBusDestinations, setAvailableBusDestinations] = useState([]);
  const [showBusOriginSuggestions, setShowBusOriginSuggestions] = useState(false);
  const [showBusDestinationSuggestions, setShowBusDestinationSuggestions] = useState(false);
  const [matchingBuses, setMatchingBuses] = useState([]);
  const [selectedBus, setSelectedBus] = useState(null);
  const [busSearchLoading, setBusSearchLoading] = useState(false);
  const [busSearchError, setBusSearchError] = useState(null);

  // Passenger Location & ETA Tracking State
  const [passengerLocation, setPassengerLocation] = useState(null);
  const [passengerLocationLoading, setPassengerLocationLoading] = useState(false);
  const [passengerLocationError, setPassengerLocationError] = useState(null);
  const [busDistance, setBusDistance] = useState(null);
  const [busEta, setBusEta] = useState(null);
  const [busEtaLoading, setBusEtaLoading] = useState(false);
  const [busEtaError, setBusEtaError] = useState(null);
  const [passengerRouteDistance, setPassengerRouteDistance] = useState(null);
  const [passengerRouteWarning, setPassengerRouteWarning] = useState(null);
  const lastEtaRequestRef = useRef(0);

  // Passenger Journey Planner & Direct Routes State
  const [pickupLocation, setPickupLocation] = useState(null);
  const [dropoffLocation, setDropoffLocation] = useState(null);
  const [pinPickerMode, setPinPickerMode] = useState(null); // 'pickup' | 'dropoff' | null
  const [directRoutes, setDirectRoutes] = useState([]);
  const [directRoutesLoading, setDirectRoutesLoading] = useState(false);
  const [directRoutesError, setDirectRoutesError] = useState(null);
  const [selectedDirectRoute, setSelectedDirectRoute] = useState(null);

  // 1. Load Initial Bus Origin / Destination Cities from DB
  useEffect(() => {
    let isMounted = true;
    async function loadBusLocations() {
      try {
        const [originsResponse, destinationsResponse] = await Promise.all([
          fetch("/api/buses/origins"),
          fetch("/api/buses/destinations"),
        ]);

        if (!isMounted) return;

        if (originsResponse.ok) {
          const origins = await originsResponse.json();
          setAvailableBusOrigins(Array.isArray(origins) ? origins : []);
        }

        if (destinationsResponse.ok) {
          const destinations = await destinationsResponse.json();
          setAvailableBusDestinations(
            Array.isArray(destinations) ? destinations : []
          );
        }
      } catch (error) {
        console.error("Failed to load bus locations:", error);
      }
    }
    loadBusLocations();
    return () => {
      isMounted = false;
    };
  }, []);

  // 2. Filter Origin & Destination Suggestions (Only When Typing)
  const filteredBusOrigins = useMemo(() => {
    const query = busOriginQuery.trim().toLowerCase();
    if (!query) return [];
    return availableBusOrigins.filter((location) =>
      location.toLowerCase().includes(query)
    );
  }, [availableBusOrigins, busOriginQuery]);

  const filteredBusDestinations = useMemo(() => {
    const query = busDestinationQuery.trim().toLowerCase();
    if (!query) return [];
    return availableBusDestinations.filter((location) =>
      location.toLowerCase().includes(query)
    );
  }, [availableBusDestinations, busDestinationQuery]);

  // 3. Merge Live WebSocket State with Search Matching Buses
  const displayBuses = useMemo(() => {
    if (!selectedBusOrigin || !selectedBusDestination) {
      return [];
    }

    const mergedBuses = matchingBuses.map((bus) => {
      const liveBus = buses.find((live) => live.id === bus.id);
      if (!liveBus) {
        return {
          ...bus,
          distanceMeters: Infinity,
          isLive: false,
          hasLiveLocation: false,
        };
      }

      const isLive = liveBus.active !== false;
      const latitude = Number(liveBus.latitude);
      const longitude = Number(liveBus.longitude);
      const isValidLocation =
        isLive &&
        Number.isFinite(latitude) &&
        Number.isFinite(longitude) &&
        !(latitude === 0 && longitude === 0);

      return {
        ...bus,
        ...liveBus,
        isLive,
        hasLiveLocation: isValidLocation,
      };
    });

    if (!passengerLocation) {
      return mergedBuses;
    }

    const passengerLat = Number(passengerLocation.latitude);
    const passengerLng = Number(passengerLocation.longitude);
    if (!Number.isFinite(passengerLat) || !Number.isFinite(passengerLng)) {
      return mergedBuses;
    }

    return mergedBuses
      .map((bus) => {
        const busLat = Number(bus.latitude);
        const busLng = Number(bus.longitude);
        const hasValidLocation =
          Number.isFinite(busLat) &&
          Number.isFinite(busLng) &&
          !(busLat === 0 && busLng === 0);

        const distanceMeters = hasValidLocation
          ? haversineDistanceMeters(passengerLat, passengerLng, busLat, busLng)
          : Infinity;

        return { ...bus, distanceMeters, hasLiveLocation: hasValidLocation };
      })
      .sort((a, b) => a.distanceMeters - b.distanceMeters);
  }, [
    matchingBuses,
    buses,
    selectedBusOrigin,
    selectedBusDestination,
    passengerLocation,
  ]);

  // 4. Auto-Deselect If Selected Bus Goes Offline AND Has No Scheduled Departure
  useEffect(() => {
    if (!selectedBus) return;

    // If the bus is scheduled, it remains selectable even without live GPS
    const isScheduled = Boolean(selectedBus.nextDepartureTime);
    if (isScheduled) return;

    if (status !== "CONNECTED") return;

    const isStillActive = buses.some(
      (b) => b.id === selectedBus.id && b.active !== false
    );

    if (!isStillActive) {
      setSelectedBus(null);
      setSelectedRoute(null);
      setPassengerLocation(null);
      setPassengerLocationError(null);
      setBusDistance(null);
      setBusEta(null);
      setBusEtaLoading(false);
      setBusEtaError(null);
    }
  }, [buses, selectedBus, status]);

  // 5. Dismiss Suggestions When Clicking Outside
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (!e.target.closest(".user-city-dropdown-wrapper")) {
        setShowBusOriginSuggestions(false);
        setShowBusDestinationSuggestions(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // 6. Search Registered Buses for Selected Origin & Destination
  useEffect(() => {
    let isMounted = true;

    if (!selectedBusOrigin || !selectedBusDestination) {
      setMatchingBuses([]);
      setSelectedBus(null);
      setBusSearchError(null);
      return;
    }

    async function searchRegisteredBuses() {
      try {
        setBusSearchLoading(true);
        setBusSearchError(null);
        setMatchingBuses([]);
        setSelectedBus(null);
        setSelectedRoute(null);

        const response = await fetch(
          `/api/buses/search?origin=${encodeURIComponent(
            selectedBusOrigin
          )}&destination=${encodeURIComponent(selectedBusDestination)}`
        );

        if (!response.ok) {
          throw new Error(`Bus search failed with status ${response.status}`);
        }

        const data = await response.json();
        if (!isMounted) return;

        const busesForRoute = Array.isArray(data) ? data : [];
        setMatchingBuses(busesForRoute);

        if (busesForRoute.length === 0) {
          setBusSearchError("No registered buses were found for this route.");
        }
      } catch (error) {
        console.error("Failed to search registered buses:", error);
        if (isMounted) {
          setMatchingBuses([]);
          setSelectedBus(null);
          setSelectedRoute(null);
          setBusSearchError("Could not search registered buses.");
        }
      } finally {
        if (isMounted) setBusSearchLoading(false);
      }
    }

    searchRegisteredBuses();

    // Periodically re-poll search results every 5s so schedule and status updates reflect live
    const pollInterval = setInterval(() => {
      if (isMounted && selectedBusOrigin && selectedBusDestination) {
        fetch(
          `/api/buses/search?origin=${encodeURIComponent(
            selectedBusOrigin
          )}&destination=${encodeURIComponent(selectedBusDestination)}`
        )
          .then((res) => (res.ok ? res.json() : []))
          .then((data) => {
            if (isMounted && Array.isArray(data)) {
              setMatchingBuses(data);
            }
          })
          .catch((err) => console.error("Poll matching buses error:", err));
      }
    }, 5000);

    return () => {
      isMounted = false;
      clearInterval(pollInterval);
    };
  }, [selectedBusOrigin, selectedBusDestination]);

  // City Selection Handlers
  const handleSelectBusOrigin = (location) => {
    setSelectedBusOrigin(location);
    setBusOriginQuery(location);
    setShowBusOriginSuggestions(false);
  };

  const handleSelectBusDestination = (location) => {
    setSelectedBusDestination(location);
    setBusDestinationQuery(location);
    setShowBusDestinationSuggestions(false);
  };

  const handleSelectBus = (bus) => {
    setSelectedBus(bus);
    setSelectedRoute(null);
    setRouteError(null);
    setPassengerLocation(null);
    setPassengerLocationError(null);
  };

  const handleClearBusSearch = () => {
    setBusOriginQuery("");
    setBusDestinationQuery("");
    setSelectedBusOrigin("");
    setSelectedBusDestination("");
    setMatchingBuses([]);
    setSelectedBus(null);
    setPassengerLocation(null);
    setPassengerLocationError(null);
    setSelectedRoute(null);
    setBusSearchError(null);
    setRouteError(null);
    setShowBusOriginSuggestions(false);
    setShowBusDestinationSuggestions(false);
  };

  // Passenger Current Location Handlers
  const handleUsePassengerCurrentLocation = () => {
    if (!navigator.geolocation) {
      setPassengerLocationError("Geolocation is not supported by this browser.");
      return;
    }
    setPassengerLocationLoading(true);
    setPassengerLocationError(null);

    navigator.geolocation.getCurrentPosition(
      (position) => {
        setPassengerLocation({
          placeId: "",
          placeName: "Current location",
          cityName: "",
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
        });
        setPassengerLocationLoading(false);
      },
      (error) => {
        console.error("Failed to get passenger location:", error);
        setPassengerLocationLoading(false);
        setPassengerLocationError("Could not get your current location. Check browser permissions.");
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 }
    );
  };

  const handleClearPassengerLocation = () => {
    setPassengerLocation(null);
    setPassengerLocationError(null);
  };

  // Reverse geocode helper for map pins & location lookups
  const reverseGeocodePin = async (lat, lng) => {
    try {
      const resp = await fetch(`/api/locations/reverse?lat=${lat}&lng=${lng}`);
      if (resp.ok) {
        const data = await resp.json();
        if (data && data.placeName) {
          return data;
        }
      }
    } catch (err) {
      console.warn("Backend reverse geocode failed, trying OSM fallback:", err);
    }

    try {
      const resp = await fetch(
        `https://nominatim.openstreetmap.org/reverse?lat=${lat}&lon=${lng}&format=jsonv2&addressdetails=1`
      );
      if (resp.ok) {
        const data = await resp.json();
        let name = data.display_name || `Pinned (${lat.toFixed(4)}, ${lng.toFixed(4)})`;
        if (name.includes(",")) {
          const parts = name.split(",");
          name = parts.slice(0, 2).map((p) => p.trim()).join(", ");
        }
        return {
          placeId: `pin-${Date.now()}`,
          placeName: name,
          cityName: data.address?.city || data.address?.town || data.address?.suburb || "",
          latitude: lat,
          longitude: lng,
        };
      }
    } catch (osmErr) {
      console.warn("OSM reverse geocode failed:", osmErr);
    }

    return {
      placeId: `pin-${Date.now()}`,
      placeName: `Pinned (${lat.toFixed(4)}, ${lng.toFixed(4)})`,
      cityName: "",
      latitude: lat,
      longitude: lng,
    };
  };

  const handlePickupPinned = async ({ lat, lng }) => {
    // 1. Immediately drop the pin on map with 0ms latency
    setPickupLocation({
      placeId: `pin-${Date.now()}`,
      placeName: "Locating address...",
      cityName: "",
      latitude: lat,
      longitude: lng,
    });
    setPinPickerMode(null);

    // 2. Fetch human-readable name in background
    const loc = await reverseGeocodePin(lat, lng);
    setPickupLocation(loc);
  };

  const handleDropoffPinned = async ({ lat, lng }) => {
    // 1. Immediately drop the pin on map with 0ms latency
    setDropoffLocation({
      placeId: `pin-${Date.now()}`,
      placeName: "Locating address...",
      cityName: "",
      latitude: lat,
      longitude: lng,
    });
    setPinPickerMode(null);

    // 2. Fetch human-readable name in background
    const loc = await reverseGeocodePin(lat, lng);
    setDropoffLocation(loc);
  };

  const handleUseCurrentLocation = () => {
    if (!navigator.geolocation) {
      setDirectRoutesError("Geolocation is not supported by this browser.");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      async (position) => {
        const lat = position.coords.latitude;
        const lng = position.coords.longitude;
        const loc = await reverseGeocodePin(lat, lng);
        setPickupLocation({
          ...loc,
          placeName: loc.placeName || "My Current Location",
        });
        setPinPickerMode(null);
      },
      (error) => {
        console.error("Failed to get current location:", error);
        setDirectRoutesError("Could not get your current location. Check browser location permissions.");
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 }
    );
  };

  const handleSwap = () => {
    const oldPickup = pickupLocation;
    setPickupLocation(dropoffLocation);
    setDropoffLocation(oldPickup);
    setPinPickerMode(null);
  };

  const handleClearJourney = () => {
    setPickupLocation(null);
    setDropoffLocation(null);
    setPinPickerMode(null);
    setDirectRoutes([]);
    setSelectedDirectRoute(null);
    setSelectedRoute(null);
    setDirectRoutesError(null);
  };

  const handleTabChange = (tab) => {
    setActiveTab(tab);
    setPinPickerMode(null);
    if (tab === "bus") {
      setSelectedDirectRoute(null);
      setSelectedRoute(null);
    } else if (tab === "journey") {
      setSelectedBus(null);
      if (selectedDirectRoute) {
        handleSelectDirectRoute(selectedDirectRoute);
      } else if (directRoutes.length > 0) {
        handleSelectDirectRoute(directRoutes[0]);
      } else {
        setSelectedRoute(null);
      }
    }
  };

  // 7. Generate Route Polyline for Selected Registered Bus
  useEffect(() => {
    let isMounted = true;
    if (!selectedBus) return;

    async function generateSelectedBusRoute() {
      try {
        setRouteLoading(true);
        setRouteError(null);

        const isLiveBus = selectedBus.active !== false && selectedBus.isLive !== false;
        const activeDirection = isLiveBus
          ? (selectedBus.travelDirection || "FORWARD")
          : (selectedBus.nextTripDirection || selectedBus.travelDirection || "FORWARD");
        const isReverse = activeDirection === "REVERSE";

        const rawOrigin = isReverse ? selectedBus.destinationLocation : selectedBus.originLocation;
        const rawDestination = isReverse ? selectedBus.originLocation : selectedBus.destinationLocation;

        if (!rawOrigin || !rawDestination) {
          throw new Error("Selected bus does not contain a complete route.");
        }

        let waypoints = [...(selectedBus.waypoints || [])]
          .sort((a, b) => (a.orderIndex || 0) - (b.orderIndex || 0))
          .map((wp) => wp.location)
          .filter(Boolean);

        if (isReverse) {
          waypoints = waypoints.reverse();
        }

        const routePoints = [rawOrigin, ...waypoints, rawDestination];

        const originLabel = isReverse
          ? (selectedBus.destinationCity || rawOrigin.cityName || rawOrigin.placeName || "Origin")
          : (selectedBus.originCity || rawOrigin.cityName || rawOrigin.placeName || "Origin");

        const destLabel = isReverse
          ? (selectedBus.originCity || rawDestination.cityName || rawDestination.placeName || "Destination")
          : (selectedBus.destinationCity || rawDestination.cityName || rawDestination.placeName || "Destination");

        const stopMarkers = routePoints.map((point, index) => ({
          lat: Number(point.latitude),
          lng: Number(point.longitude),
          name: point.placeName || point.cityName || `Stop ${index + 1}`,
          type:
            index === 0
              ? "origin"
              : index === routePoints.length - 1
              ? "destination"
              : "waypoint",
        }));

        // OPTIMIZATION: If routePolyline was pre-computed on bus registration, use it directly!
        // Decodes compact Google Encoded Polyline (~3KB) or parses legacy JSON array.
        // 0ms latency, zero extra Google API calls, identical route path geometry.
        if (selectedBus.routePolyline) {
          try {
            let storedPath = null;
            const poly = selectedBus.routePolyline.trim();

            if (poly.startsWith("[") && poly.endsWith("]")) {
              // Legacy JSON array fallback
              storedPath = JSON.parse(poly);
            } else {
              // Google Encoded Polyline string
              storedPath = decodePolyline(poly);
            }

            if (Array.isArray(storedPath) && storedPath.length >= 2) {
              if (isReverse) {
                storedPath = [...storedPath].reverse();
              }
              if (!isMounted) return;
              setSelectedRoute({
                id: selectedBus.id,
                name: `${originLabel} → ${destLabel}`,
                color: "#3b82f6",
                path: storedPath,
                stopMarkers,
                distanceMeters: null,
                durationMillis: null,
              });
              setRouteLoading(false);
              return;
            }
          } catch (polyErr) {
            console.warn("Failed to decode stored routePolyline, falling back to Google Routes API:", polyErr);
          }
        }

        // Fallback: Compute via Google Routes API if no pre-computed polyline exists
        const googleMaps = await loadGoogleMaps();
        if (!isMounted) return;

        const { Route: GoogleRoute } = await googleMaps.importLibrary("routes");
        const intermediates = routePoints.slice(1, -1).map((point) => ({
          location: { lat: Number(point.latitude), lng: Number(point.longitude) },
          via: true,
        }));

        const result = await GoogleRoute.computeRoutes({
          origin: { lat: Number(rawOrigin.latitude), lng: Number(rawOrigin.longitude) },
          destination: { lat: Number(rawDestination.latitude), lng: Number(rawDestination.longitude) },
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
          latitude: typeof point.lat === "function" ? point.lat() : point.lat,
          longitude: typeof point.lng === "function" ? point.lng() : point.lng,
        }));

        if (!isMounted) return;

        setSelectedRoute({
          id: selectedBus.id,
          name: `${originLabel} → ${destLabel}`,
          color: "#3b82f6",
          path: roadPath,
          stopMarkers,
          distanceMeters: route.distanceMeters ?? null,
          durationMillis: route.durationMillis ?? null,
        });
        setRouteLoading(false);
      } catch (error) {
        console.error("Failed to generate selected bus route:", error);
        if (isMounted) {
          setSelectedRoute(null);
          setRouteError("Could not display the selected bus route.");
          setRouteLoading(false);
        }
      }
    }

    generateSelectedBusRoute();
    return () => {
      isMounted = false;
    };
  }, [selectedBus]);

  // Direct Route Selection & Map Polyline Setup
  const handleSelectDirectRoute = (option) => {
    setSelectedDirectRoute(option);
    if (!option) {
      setSelectedRoute(null);
      return;
    }

    try {
      let path = [];
      if (option.routePolyline) {
        const poly = option.routePolyline.trim();
        if (poly.startsWith("[") && poly.endsWith("]")) {
          path = JSON.parse(poly);
        } else {
          path = decodePolyline(poly);
        }
      }

      // If this is a return/reverse trip, reverse the polyline coordinates for correct directional rendering
      if (option.travelDirection === "REVERSE" && Array.isArray(path)) {
        path = [...path].reverse();
      }

      const stopMarkers = [];
      // Exact Boarding Stop coordinates from backend
      if (option.boardStopLat && option.boardStopLng) {
        stopMarkers.push({
          lat: Number(option.boardStopLat),
          lng: Number(option.boardStopLng),
          name: `Board: ${option.boardStopName || "Boarding Point"} (${option.pickupWalkMeters}m walk)`,
          type: "origin",
        });
      } else if (Array.isArray(path) && path.length > 0) {
        stopMarkers.push({
          lat: Number(path[0].latitude),
          lng: Number(path[0].longitude),
          name: `Board: ${option.boardStopName || "Boarding Point"}`,
          type: "origin",
        });
      }

      // Exact Alighting Stop coordinates from backend
      if (option.alightStopLat && option.alightStopLng) {
        stopMarkers.push({
          lat: Number(option.alightStopLat),
          lng: Number(option.alightStopLng),
          name: `Alight: ${option.alightStopName || "Drop-off Point"} (${option.dropoffWalkMeters}m walk)`,
          type: "destination",
        });
      } else if (Array.isArray(path) && path.length > 0) {
        stopMarkers.push({
          lat: Number(path[path.length - 1].latitude),
          lng: Number(path[path.length - 1].longitude),
          name: `Alight: ${option.alightStopName || "Drop-off Point"}`,
          type: "destination",
        });
      }

      setSelectedRoute({
        id: option.busId || `route-${option.routeNumber}`,
        name: `Route ${option.routeNumber} (${option.originCity} ➔ ${option.destinationCity})`,
        color: option.color || "#10b981",
        path,
        stopMarkers,
        distanceMeters: null,
        durationMillis: null,
      });
    } catch (err) {
      console.error("Failed to decode direct route polyline:", err);
    }
  };

  // 8. Query Direct Matching Bus Routes whenever Pickup or Dropoff changes
  useEffect(() => {
    let isMounted = true;
    if (activeTab !== "journey") return;

    if (!pickupLocation || !dropoffLocation) {
      setDirectRoutes([]);
      setDirectRoutesLoading(false);
      setDirectRoutesError(null);
      setSelectedDirectRoute(null);
      setSelectedRoute(null);
      return;
    }

    const pLat = Number(pickupLocation.latitude);
    const pLng = Number(pickupLocation.longitude);
    const dLat = Number(dropoffLocation.latitude);
    const dLng = Number(dropoffLocation.longitude);

    if (
      !Number.isFinite(pLat) ||
      !Number.isFinite(pLng) ||
      !Number.isFinite(dLat) ||
      !Number.isFinite(dLng)
    ) {
      return;
    }

    async function searchDirectRoutes() {
      try {
        setDirectRoutesLoading(true);
        setDirectRoutesError(null);

        const url = `/api/journey/direct?originLat=${pLat}&originLng=${pLng}&destLat=${dLat}&destLng=${dLng}`;
        const response = await fetch(url);
        if (!isMounted) return;

        if (!response.ok) {
          throw new Error(`Journey service returned ${response.status}`);
        }

        const options = await response.json();
        if (!isMounted) return;

        const results = Array.isArray(options) ? options : [];
        setDirectRoutes(results);
        setDirectRoutesLoading(false);

        if (results.length > 0) {
          handleSelectDirectRoute(results[0]);
        } else {
          setSelectedDirectRoute(null);
          setSelectedRoute(null);
        }
      } catch (err) {
        console.error("Failed to query direct routes:", err);
        if (isMounted) {
          setDirectRoutes([]);
          setDirectRoutesError("Failed to find direct bus routes. Please try another location.");
          setDirectRoutesLoading(false);
        }
      }
    }

    searchDirectRoutes();
    return () => {
      isMounted = false;
    };
  }, [
    activeTab,
    pickupLocation?.latitude,
    pickupLocation?.longitude,
    dropoffLocation?.latitude,
    dropoffLocation?.longitude,
  ]);

  // 9. Live Selected Bus Identification & Proximity Check
  const liveSelectedBus = selectedBus
    ? buses.find(
        (bus) =>
          bus.id === selectedBus.id &&
          bus.active !== false &&
          Number.isFinite(Number(bus.latitude)) &&
          Number.isFinite(Number(bus.longitude)) &&
          !(Number(bus.latitude) === 0 && Number(bus.longitude) === 0)
      ) || null
    : null;

  const debugSelectedRoute =
    selectedRoute && debugRouteConnection
      ? { ...selectedRoute, debugConnection: debugRouteConnection }
      : selectedRoute;

  useEffect(() => {
    if (!passengerLocation || !selectedRoute?.path) {
      setPassengerRouteDistance(null);
      setPassengerRouteWarning(null);
      setDebugRouteConnection(null);
      return;
    }

    const passengerLat = Number(passengerLocation.latitude);
    const passengerLng = Number(passengerLocation.longitude);
    if (!Number.isFinite(passengerLat) || !Number.isFinite(passengerLng)) {
      setPassengerRouteDistance(null);
      setDebugRouteConnection(null);
      setPassengerRouteWarning(null);
      return;
    }

    const routePath = selectedRoute.path;
    if (!Array.isArray(routePath) || routePath.length < 2) {
      setPassengerRouteDistance(null);
      setDebugRouteConnection(null);
      setPassengerRouteWarning(null);
      return;
    }

    let nearestDistance = Infinity;
    let nearestRoutePoint = null;

    for (const point of routePath) {
      const routeLat = Number(point.latitude);
      const routeLng = Number(point.longitude);
      if (!Number.isFinite(routeLat) || !Number.isFinite(routeLng)) continue;

      const distance = haversineDistanceMeters(passengerLat, passengerLng, routeLat, routeLng);
      if (distance < nearestDistance) {
        nearestDistance = distance;
        nearestRoutePoint = { latitude: routeLat, longitude: routeLng };
      }
    }

    if (!Number.isFinite(nearestDistance)) {
      setPassengerRouteDistance(null);
      setPassengerRouteWarning(null);
      setDebugRouteConnection(null);
      return;
    }

    setPassengerRouteDistance(nearestDistance);
    setDebugRouteConnection({
      passenger: { latitude: passengerLat, longitude: passengerLng },
      nearestRoutePoint,
    });

    const ROUTE_PROXIMITY_LIMIT = 1000;
    if (nearestDistance > ROUTE_PROXIMITY_LIMIT) {
      setPassengerRouteWarning("The bus does not seem to be travelling through your selected location.");
    } else {
      setPassengerRouteWarning(null);
    }
  }, [passengerLocation, selectedRoute]);

  // 10. ETA Calculation from Live Bus to Passenger Boarding Point
  useEffect(() => {
    let isMounted = true;
    if (!passengerLocation || !liveSelectedBus || !selectedRoute?.path) {
      setBusDistance(null);
      setBusEta(null);
      setBusEtaError(null);
      setBusEtaLoading(false);
      return;
    }

    const busLatitude = Number(liveSelectedBus.latitude);
    const busLongitude = Number(liveSelectedBus.longitude);
    const passengerLatitude = Number(passengerLocation.latitude);
    const passengerLongitude = Number(passengerLocation.longitude);

    if (
      !Number.isFinite(busLatitude) ||
      !Number.isFinite(busLongitude) ||
      !Number.isFinite(passengerLatitude) ||
      !Number.isFinite(passengerLongitude) ||
      (busLatitude === 0 && busLongitude === 0)
    ) {
      setBusEta(null);
      setBusDistance(null);
      setBusEtaError("Waiting for the bus's live location...");
      return;
    }

    let nearestDistance = Infinity;
    let nearestRoutePoint = null;
    for (const point of selectedRoute.path) {
      const rLat = Number(point.latitude);
      const rLng = Number(point.longitude);
      if (!Number.isFinite(rLat) || !Number.isFinite(rLng)) continue;

      const dist = haversineDistanceMeters(passengerLatitude, passengerLongitude, rLat, rLng);
      if (dist < nearestDistance) {
        nearestDistance = dist;
        nearestRoutePoint = { latitude: rLat, longitude: rLng };
      }
    }

    if (!nearestRoutePoint) {
      setBusDistance(null);
      setBusEta(null);
      setBusEtaError("Could not find a point on the bus route.");
      setBusEtaLoading(false);
      return;
    }

    const now = Date.now();
    if (now - lastEtaRequestRef.current < 10000) return;
    lastEtaRequestRef.current = now;

    async function calculateBusArrival() {
      try {
        setBusEtaLoading(true);
        setBusEtaError(null);
        const googleMaps = await loadGoogleMaps();
        if (!isMounted) return;

        const { Route: GoogleRoute } = await googleMaps.importLibrary("routes");
        const result = await GoogleRoute.computeRoutes({
          origin: { lat: busLatitude, lng: busLongitude },
          destination: { lat: nearestRoutePoint.latitude, lng: nearestRoutePoint.longitude },
          travelMode: "DRIVING",
          fields: ["distanceMeters", "durationMillis"],
        });

        if (!result.routes || result.routes.length === 0) {
          throw new Error("Google Routes returned no route.");
        }

        const route = result.routes[0];
        const distanceKm = Number(route.distanceMeters || 0) / 1000;
        const totalMinutes = Math.max(1, Math.round(Number(route.durationMillis || 0) / 60000));

        if (!isMounted) return;
        setBusDistance(`${distanceKm.toFixed(1)} km`);
        setBusEta(`${totalMinutes} min`);
        setBusEtaLoading(false);
        setBusEtaError(null);
      } catch (error) {
        console.error("Failed to calculate bus arrival:", error);
        if (!isMounted) return;
        setBusDistance(null);
        setBusEta(null);
        setBusEtaError("Could not calculate bus arrival time.");
        setBusEtaLoading(false);
      }
    }

    calculateBusArrival();
    return () => {
      isMounted = false;
    };
  }, [passengerLocation, selectedRoute, liveSelectedBus?.latitude, liveSelectedBus?.longitude]);

  return (
    <div className="user-dashboard-container">
      {/* ROUTE PLANNER TOGGLE */}
      <button
        type="button"
        onClick={() => setIsRoutePanelOpen((prev) => !prev)}
        className="user-route-panel-toggle"
      >
        <Compass size={16} />
        {isRoutePanelOpen ? "Hide Route Planner" : "Plan a Journey"}
      </button>

      {/* SIDE PANEL */}
      {isRoutePanelOpen && (
        <div className="user-route-panel">
          {/* PANEL HEADER */}
          <div className="user-route-panel-header">
            <div>
              <div className="user-route-panel-title">Journey Planner</div>
              <div className="user-route-panel-subtitle">
                Find a registered bus or plan your own journey.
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

          {/* TABS */}
          <div className="user-planner-tabs">
            <button
              type="button"
              className={`user-planner-tab ${activeTab === "bus" ? "active" : ""}`}
              onClick={() => handleTabChange("bus")}
            >
              <Bus size={15} />
              Find a Bus
            </button>

            <button
              type="button"
              className={`user-planner-tab ${activeTab === "journey" ? "active" : ""}`}
              onClick={() => handleTabChange("journey")}
            >
              <Compass size={15} />
              Plan a Journey
            </button>
          </div>

          {/* TAB 1: FIND A BUS */}
          {activeTab === "bus" && (
            <div className="user-tab-content">
              <BusSearchTab
                busOriginQuery={busOriginQuery}
                setBusOriginQuery={setBusOriginQuery}
                busDestinationQuery={busDestinationQuery}
                setBusDestinationQuery={setBusDestinationQuery}
                selectedBusOrigin={selectedBusOrigin}
                setSelectedBusOrigin={setSelectedBusOrigin}
                selectedBusDestination={selectedBusDestination}
                setSelectedBusDestination={setSelectedBusDestination}
                filteredBusOrigins={filteredBusOrigins}
                filteredBusDestinations={filteredBusDestinations}
                showBusOriginSuggestions={showBusOriginSuggestions}
                setShowBusOriginSuggestions={setShowBusOriginSuggestions}
                showBusDestinationSuggestions={showBusDestinationSuggestions}
                setShowBusDestinationSuggestions={setShowBusDestinationSuggestions}
                handleSelectBusOrigin={handleSelectBusOrigin}
                handleSelectBusDestination={handleSelectBusDestination}
                handleClearBusSearch={handleClearBusSearch}
                busSearchLoading={busSearchLoading}
                displayBuses={displayBuses}
                selectedBus={selectedBus}
                handleSelectBus={handleSelectBus}
              />

              <LiveTrackingCard
                selectedBus={selectedBus}
                liveSelectedBus={liveSelectedBus}
                passengerLocation={passengerLocation}
                passengerLocationLoading={passengerLocationLoading}
                passengerLocationError={passengerLocationError}
                passengerRouteWarning={passengerRouteWarning}
                passengerRouteDistance={passengerRouteDistance}
                busDistance={busDistance}
                busEta={busEta}
                busEtaLoading={busEtaLoading}
                busEtaError={busEtaError}
                handleUsePassengerCurrentLocation={handleUsePassengerCurrentLocation}
                handleClearPassengerLocation={handleClearPassengerLocation}
                setPassengerLocation={setPassengerLocation}
                setPassengerLocationError={setPassengerLocationError}
              />
            </div>
          )}

          {/* TAB 2: PLAN JOURNEY */}
          {activeTab === "journey" && (
            <div className="user-tab-content">
              <JourneyPlannerTab
                pickupLocation={pickupLocation}
                setPickupLocation={setPickupLocation}
                dropoffLocation={dropoffLocation}
                setDropoffLocation={setDropoffLocation}
                handleUseCurrentLocation={handleUseCurrentLocation}
                handleSwap={handleSwap}
                handleClearJourney={handleClearJourney}
                pinPickerMode={pinPickerMode}
                setPinPickerMode={setPinPickerMode}
                directRoutes={directRoutes}
                directRoutesLoading={directRoutesLoading}
                directRoutesError={directRoutesError}
                selectedDirectRoute={selectedDirectRoute}
                handleSelectDirectRoute={handleSelectDirectRoute}
              />
            </div>
          )}
        </div>
      )}

      {/* MAIN MAP */}
      <BusMap
        buses={
          liveSelectedBus
            ? [liveSelectedBus]
            : selectedBus
            ? []
            : activeTab === "journey" && selectedDirectRoute
            ? buses.filter(
                (b) =>
                  b.id === selectedDirectRoute.busId ||
                  b.routeNumber === selectedDirectRoute.routeNumber
              )
            : displayBuses.filter((b) => b.hasLiveLocation)
        }
        selectedRoute={debugSelectedRoute}
        h3Layers={h3Layers}
        showH3Hexagons={showH3Hexagons}
        pickupLocation={pickupLocation}
        dropoffLocation={dropoffLocation}
        pinPickerMode={pinPickerMode}
        onPickupPinned={handlePickupPinned}
        onDropoffPinned={handleDropoffPinned}
        directJourney={selectedDirectRoute}
        devMode={devMode}
      />

      {/* FLOATING H3 & DEV CONTROLS */}
      {(selectedRoute || selectedDirectRoute) && (
        <div className="user-h3-floating-panel">
          {selectedRoute && h3Layers && showH3Hexagons && (
            <div className="user-h3-legend-card">
              <div className="user-h3-legend-item">
                <span className="user-h3-legend-swatch dist0" />
                <span>dist = 0 (Route: {h3Layers.dist0?.length || 0}⬡)</span>
              </div>
              <div className="user-h3-legend-item">
                <span className="user-h3-legend-swatch dist1" />
                <span>dist = 1 (~300m walk: {h3Layers.dist1?.length || 0}⬡)</span>
              </div>
              <div className="user-h3-legend-item">
                <span className="user-h3-legend-swatch dist2" />
                <span>dist = 2 (~600m walk: {h3Layers.dist2?.length || 0}⬡)</span>
              </div>
            </div>
          )}

          <div className="user-floating-btns-group">
            {selectedRoute && h3Layers && (
              <button
                type="button"
                onClick={() => setShowH3Hexagons((prev) => !prev)}
                className={`user-h3-toggle-btn ${showH3Hexagons ? "active" : ""}`}
                title="Toggle H3 transit hexagon rings (dist 0, 1, 2)"
              >
                <Hexagon size={15} fill={showH3Hexagons ? "#facc15" : "none"} />
                <span>H3 Hexagons {showH3Hexagons ? "ON" : "OFF"}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setDevMode((prev) => !prev)}
              className={`user-dev-toggle-btn ${devMode ? "active" : ""}`}
              title="Toggle Dev Mode Inspector (Route Projection Telemetry)"
            >
              <Sliders size={15} />
              <span>Dev Inspector {devMode ? "ON" : "OFF"}</span>
            </button>
          </div>
        </div>
      )}

      {/* DEV MODE INSPECTOR HUD CARD */}
      {devMode && selectedDirectRoute && (
        <div className="user-dev-hud-card">
          <div className="user-dev-hud-header">
            <div className="user-dev-hud-title">
              <span className="user-dev-pulse-dot" />
              <span>ROAD PROJECTION TELEMETRY</span>
            </div>
            <span
              className={`user-dev-direction-badge ${selectedDirectRoute.travelDirection?.toLowerCase()}`}
            >
              {selectedDirectRoute.travelDirection || "FORWARD"}
            </span>
          </div>

          <div className="user-dev-hud-body">
            {/* Route & Distance */}
            <div className="user-dev-metric-row">
              <span className="user-dev-metric-label">Corridor:</span>
              <span className="user-dev-metric-val">
                Route {selectedDirectRoute.routeNumber} ({selectedDirectRoute.originCity} ➔ {selectedDirectRoute.destinationCity})
              </span>
            </div>

            <div className="user-dev-metric-row">
              <span className="user-dev-metric-label">Road Ride Distance:</span>
              <span className="user-dev-metric-val highlight">
                {selectedDirectRoute.rideDistanceKm > 0 ? `${selectedDirectRoute.rideDistanceKm} km` : "N/A"}
              </span>
            </div>

            <div className="user-dev-divider" />

            {/* Boarding Point Projection */}
            <div className="user-dev-section-title">📍 Boarding Snapping</div>
            <div className="user-dev-metric-row">
              <span className="user-dev-metric-label">Snapped Vertex:</span>
              <span className="user-dev-metric-val cyan">
                #{selectedDirectRoute.boardPolylineIndex} of {selectedDirectRoute.totalPolylinePoints}
              </span>
            </div>
            <div className="user-dev-metric-row">
              <span className="user-dev-metric-label">Road Coords:</span>
              <span className="user-dev-metric-val mono">
                {selectedDirectRoute.boardStopLat?.toFixed(5)}, {selectedDirectRoute.boardStopLng?.toFixed(5)}
              </span>
            </div>
            <div className="user-dev-metric-row">
              <span className="user-dev-metric-label">Walk to Road:</span>
              <span className="user-dev-metric-val">
                ~{selectedDirectRoute.pickupWalkMeters} m
              </span>
            </div>
            <div className="user-dev-metric-row">
              <span className="user-dev-metric-label">H3 Cell:</span>
              <span className="user-dev-metric-val mono">
                {selectedDirectRoute.pickupHex} (Lvl {selectedDirectRoute.pickupDistanceLevel})
              </span>
            </div>

            <div className="user-dev-divider" />

            {/* Alighting Point Projection */}
            <div className="user-dev-section-title">🏁 Alighting Snapping</div>
            <div className="user-dev-metric-row">
              <span className="user-dev-metric-label">Snapped Vertex:</span>
              <span className="user-dev-metric-val purple">
                #{selectedDirectRoute.alightPolylineIndex} of {selectedDirectRoute.totalPolylinePoints}
              </span>
            </div>
            <div className="user-dev-metric-row">
              <span className="user-dev-metric-label">Road Coords:</span>
              <span className="user-dev-metric-val mono">
                {selectedDirectRoute.alightStopLat?.toFixed(5)}, {selectedDirectRoute.alightStopLng?.toFixed(5)}
              </span>
            </div>
            <div className="user-dev-metric-row">
              <span className="user-dev-metric-label">Walk to Dest:</span>
              <span className="user-dev-metric-val">
                ~{selectedDirectRoute.dropoffWalkMeters} m
              </span>
            </div>
            <div className="user-dev-metric-row">
              <span className="user-dev-metric-label">H3 Cell:</span>
              <span className="user-dev-metric-val mono">
                {selectedDirectRoute.dropoffHex} (Lvl {selectedDirectRoute.dropoffDistanceLevel})
              </span>
            </div>

            <div className="user-dev-divider" />

            {/* Traversal Summary */}
            <div className="user-dev-metric-row">
              <span className="user-dev-metric-label">Vertices Traversed:</span>
              <span className="user-dev-metric-val">
                {Math.abs(selectedDirectRoute.alightPolylineIndex - selectedDirectRoute.boardPolylineIndex)} vertices
              </span>
            </div>
            <div className="user-dev-metric-row">
              <span className="user-dev-metric-label">Live GPS Status:</span>
              <span className="user-dev-metric-val" style={{ color: selectedDirectRoute.hasLiveBus ? "#10b981" : "#94a3b8" }}>
                {selectedDirectRoute.hasLiveBus ? "● Active Live GPS" : "○ Static Route"}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* OWNER PORTAL BUTTON */}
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
