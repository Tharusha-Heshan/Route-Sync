import React, { useEffect, useMemo, useRef, useState } from "react";
import { loadGoogleMaps } from "../lib/loadGoogleMaps";
import { decodePolyline } from "../lib/routeDirections";
import BusMap from "../components/common/BusMap";
import { useWebSocket } from "../hooks/useWebSocket";
import { useNavigate } from "react-router-dom";
import { Bus, Compass, X, Hexagon } from "lucide-react";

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

  // Passenger Custom Journey State
  const [originLocation, setOriginLocation] = useState(null);
  const [destinationLocation, setDestinationLocation] = useState(null);
  const [middleStops, setMiddleStops] = useState([]);
  const [newMiddleLocation, setNewMiddleLocation] = useState(null);
  const dragItem = useRef(null);
  const dragOverItem = useRef(null);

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

  // Custom Journey Location Handlers
  const handleUseCurrentLocation = () => {
    if (!navigator.geolocation) {
      setRouteError("Geolocation is not supported by this browser.");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setOriginLocation({
          placeId: "",
          placeName: "Current location",
          cityName: "",
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
        });
        setRouteError(null);
      },
      (error) => {
        console.error("Failed to get current location:", error);
        setRouteError("Could not get your current location. Check location permission.");
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 }
    );
  };

  const handleAddMiddleStop = () => {
    if (!newMiddleLocation) return;
    setMiddleStops((prev) => [...prev, { location: newMiddleLocation }]);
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
    if (dragItem.current === null || dragOverItem.current === null) return;
    const updated = [...middleStops];
    const dragged = updated[dragItem.current];
    updated.splice(dragItem.current, 1);
    updated.splice(dragOverItem.current, 0, dragged);
    setMiddleStops(updated);
    dragItem.current = null;
    dragOverItem.current = null;
  };

  const handleSwap = () => {
    const oldOrigin = originLocation;
    setOriginLocation(destinationLocation);
    setDestinationLocation(oldOrigin);
    setSelectedRoute(null);
    setRouteError(null);
  };

  const handleClearJourney = () => {
    setOriginLocation(null);
    setDestinationLocation(null);
    setMiddleStops([]);
    setNewMiddleLocation(null);
    setSelectedRoute(null);
    setRouteError(null);
  };

  const handleTabChange = (tab) => {
    setActiveTab(tab);
    setSelectedRoute(null);
    setRouteError(null);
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

  // 8. Generate Route for Custom Journey Planner
  useEffect(() => {
    let isMounted = true;
    if (activeTab !== "journey") return;

    if (selectedBus) {
      setSelectedBus(null);
    }

    if (!originLocation || !destinationLocation) {
      setSelectedRoute(null);
      setRouteLoading(false);
      return;
    }

    async function generatePassengerRoute() {
      try {
        setRouteLoading(true);
        setRouteError(null);

        const googleMaps = await loadGoogleMaps();
        if (!isMounted) return;

        const { Route: GoogleRoute } = await googleMaps.importLibrary("routes");
        const waypoints = [...middleStops]
          .map((stop) => stop.location || stop)
          .filter(Boolean);

        const routePoints = [originLocation, ...waypoints, destinationLocation];
        const intermediates = routePoints.slice(1, -1).map((point) => ({
          location: { lat: Number(point.latitude), lng: Number(point.longitude) },
          via: true,
        }));

        const result = await GoogleRoute.computeRoutes({
          origin: { lat: Number(originLocation.latitude), lng: Number(originLocation.longitude) },
          destination: { lat: Number(destinationLocation.latitude), lng: Number(destinationLocation.longitude) },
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

        if (!isMounted) return;

        setSelectedRoute({
          id: "user-route",
          name: `${originLocation.placeName || "Start"} → ${destinationLocation.placeName || "Destination"}`,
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
          setRouteError("Could not calculate a road route for these locations.");
          setRouteLoading(false);
        }
      }
    }

    generatePassengerRoute();
    return () => {
      isMounted = false;
    };
  }, [activeTab, originLocation, destinationLocation, middleStops]);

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
                originLocation={originLocation}
                setOriginLocation={setOriginLocation}
                destinationLocation={destinationLocation}
                setDestinationLocation={setDestinationLocation}
                middleStops={middleStops}
                newMiddleLocation={newMiddleLocation}
                setNewMiddleLocation={setNewMiddleLocation}
                handleAddMiddleStop={handleAddMiddleStop}
                removeMiddleStop={removeMiddleStop}
                handleDragStart={handleDragStart}
                handleDragEnter={handleDragEnter}
                handleDrop={handleDrop}
                handleUseCurrentLocation={handleUseCurrentLocation}
                handleSwap={handleSwap}
                handleClearJourney={handleClearJourney}
                setSelectedRoute={setSelectedRoute}
                setRouteError={setRouteError}
                routeLoading={routeLoading}
                routeError={routeError}
                selectedRoute={selectedRoute}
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
            : displayBuses.filter((b) => b.hasLiveLocation)
        }
        selectedRoute={debugSelectedRoute}
        h3Layers={h3Layers}
        showH3Hexagons={showH3Hexagons}
      />

      {/* FLOATING H3 CONTROLS & MULTI-LEVEL LEGEND */}
      {selectedRoute && h3Layers && (
        <div className="user-h3-floating-panel">
          {showH3Hexagons && (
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

          <button
            type="button"
            onClick={() => setShowH3Hexagons((prev) => !prev)}
            className={`user-h3-toggle-btn ${showH3Hexagons ? "active" : ""}`}
            title="Toggle H3 transit hexagon rings (dist 0, 1, 2)"
          >
            <Hexagon size={15} fill={showH3Hexagons ? "#facc15" : "none"} />
            <span>
              H3 Hexagons {showH3Hexagons ? "ON" : "OFF"}
            </span>
          </button>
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
