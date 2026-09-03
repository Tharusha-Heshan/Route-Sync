import React, { useEffect, useMemo, useRef, useState } from "react";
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
  Compass,
  LocateFixed,
  GripVertical,
} from "lucide-react";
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
  // Live bus updates from WebSocket
  const { buses, status } = useWebSocket();

  // =========================================================
  // GENERAL PANEL STATE
  // =========================================================

  const [isRoutePanelOpen, setIsRoutePanelOpen] = useState(true);

  const [activeTab, setActiveTab] = useState("bus");

  const [selectedRoute, setSelectedRoute] = useState(null);

  const [routeLoading, setRouteLoading] = useState(false);
  const [routeError, setRouteError] = useState(null);

  // =========================================================
  // REGISTERED BUS SEARCH STATE
  // =========================================================

  const [busOriginQuery, setBusOriginQuery] = useState("");
  const [busDestinationQuery, setBusDestinationQuery] = useState("");

  const [selectedBusOrigin, setSelectedBusOrigin] = useState("");
  const [selectedBusDestination, setSelectedBusDestination] = useState("");

  const [availableBusOrigins, setAvailableBusOrigins] = useState([]);
  const [availableBusDestinations, setAvailableBusDestinations] = useState([]);

  const [showBusOriginSuggestions, setShowBusOriginSuggestions] =
    useState(false);

  const [showBusDestinationSuggestions, setShowBusDestinationSuggestions] =
    useState(false);

  const [matchingBuses, setMatchingBuses] = useState([]);

  const [selectedBus, setSelectedBus] = useState(null);

  const [passengerLocation, setPassengerLocation] = useState(null);
  const [passengerLocationLoading, setPassengerLocationLoading] =
    useState(false);
  const [passengerLocationError, setPassengerLocationError] = useState(null);

  const [busDistance, setBusDistance] = useState(null);
  const [busEta, setBusEta] = useState(null);
  const [busEtaLoading, setBusEtaLoading] = useState(false);
  const [busEtaError, setBusEtaError] = useState(null);

  const [passengerRouteDistance, setPassengerRouteDistance] = useState(null);
  const [passengerRouteWarning, setPassengerRouteWarning] = useState(null);

  const lastEtaRequestRef = useRef(0);

  const [busSearchLoading, setBusSearchLoading] = useState(false);
  const [busSearchError, setBusSearchError] = useState(null);

  // =========================================================
  // PASSENGER JOURNEY STATE
  // =========================================================

  const [originLocation, setOriginLocation] = useState(null);
  const [destinationLocation, setDestinationLocation] = useState(null);

  const [middleStops, setMiddleStops] = useState([]);
  const [newMiddleLocation, setNewMiddleLocation] = useState(null);

  const dragItem = useRef(null);
  const dragOverItem = useRef(null);

  // =========================================================
  // LOAD REGISTERED BUS LOCATION VALUES
  // =========================================================

  useEffect(() => {
    let isMounted = true;

    async function loadBusLocations() {
      try {
        const [originsResponse, destinationsResponse] = await Promise.all([
          fetch("/api/buses/origins"),
          fetch("/api/buses/destinations"),
        ]);

        if (!isMounted) {
          return;
        }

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
        console.warn("Failed to load registered bus locations:", error);
      }
    }

    loadBusLocations();

    return () => {
      isMounted = false;
    };
  }, []);

  // =========================================================
  // DYNAMIC LIVE ORIGINS AND DESTINATIONS (API + WEBSOCKET)
  // =========================================================

  const combinedBusOrigins = useMemo(() => {
    const set = new Set(availableBusOrigins);
    buses.forEach((b) => {
      if (b.active !== false) {
        const name = b.originCity || b.originLocation?.cityName;
        if (name) set.add(name);
      }
    });
    return Array.from(set).sort();
  }, [availableBusOrigins, buses]);

  const combinedBusDestinations = useMemo(() => {
    const set = new Set(availableBusDestinations);
    buses.forEach((b) => {
      if (b.active !== false) {
        const name = b.destinationCity || b.destinationLocation?.cityName;
        if (name) set.add(name);
      }
    });
    return Array.from(set).sort();
  }, [availableBusDestinations, buses]);

  // =========================================================
  // FILTER REGISTERED BUS ORIGINS (ONLY WHEN TYPING)
  // =========================================================

  const filteredBusOrigins = useMemo(() => {
    const query = busOriginQuery.trim().toLowerCase();
    if (!query) return [];
    return combinedBusOrigins.filter((location) =>
      location.toLowerCase().includes(query)
    );
  }, [combinedBusOrigins, busOriginQuery]);

  // =========================================================
  // FILTER REGISTERED BUS DESTINATIONS (ONLY WHEN TYPING)
  // =========================================================

  const filteredBusDestinations = useMemo(() => {
    const query = busDestinationQuery.trim().toLowerCase();
    if (!query) return [];
    return combinedBusDestinations.filter((location) =>
      location.toLowerCase().includes(query)
    );
  }, [combinedBusDestinations, busDestinationQuery]);

  // =========================================================
  // REAL-TIME ALL ACTIVE BUSES (WEBSOCKET STREAM)
  // =========================================================

  const allActiveBuses = useMemo(() => {
    // Only show live buses actively streaming GPS
    return buses.filter((b) => b.active !== false);
  }, [buses]);

  // Dynamically filter showing buses based on search inputs (query or selected)
  const displayBuses = useMemo(() => {
    const origFilter = (selectedBusOrigin || busOriginQuery)
      .trim()
      .toLowerCase();
    const destFilter = (selectedBusDestination || busDestinationQuery)
      .trim()
      .toLowerCase();

    // Unless a search filter is entered, do not show any buses
    if (!origFilter && !destFilter) {
      return [];
    }

    return allActiveBuses.filter((bus) => {
      const orig = (
        bus.originCity ||
        bus.originLocation?.cityName ||
        ""
      ).toLowerCase();
      const dest = (
        bus.destinationCity ||
        bus.destinationLocation?.cityName ||
        ""
      ).toLowerCase();

      const matchesOrig = !origFilter || orig.includes(origFilter);
      const matchesDest = !destFilter || dest.includes(destFilter);

      return matchesOrig && matchesDest;
    });
  }, [
    allActiveBuses,
    selectedBusOrigin,
    busOriginQuery,
    selectedBusDestination,
    busDestinationQuery,
  ]);

  // =========================================================
  // AUTO-DESELECT IF SELECTED BUS GOES OFFLINE / STOPS SHARING
  // =========================================================
  useEffect(() => {
    if (!selectedBus || status !== "CONNECTED") return;

    // Check if the selected bus is still live in the WebSocket stream
    const isStillActive = buses.some(
      (b) => b.id === selectedBus.id && b.active !== false
    );

    if (!isStillActive) {
      // The bus stopped sharing GPS or went offline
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

  // Close suggestions when clicking outside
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

  // =========================================================
  // SEARCH REGISTERED BUSES
  // =========================================================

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

        if (!isMounted) {
          return;
        }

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
        if (isMounted) {
          setBusSearchLoading(false);
        }
      }
    }

    searchRegisteredBuses();

    return () => {
      isMounted = false;
    };
  }, [selectedBusOrigin, selectedBusDestination]);

  // =========================================================
  // SELECT BUS ORIGIN
  // =========================================================

  const handleSelectBusOrigin = (location) => {
    setSelectedBusOrigin(location);
    setBusOriginQuery(location);
    setShowBusOriginSuggestions(false);
  };

  // =========================================================
  // SELECT BUS DESTINATION
  // =========================================================

  const handleSelectBusDestination = (location) => {
    setSelectedBusDestination(location);
    setBusDestinationQuery(location);
    setShowBusDestinationSuggestions(false);
  };

  const handleSelectBus = (bus) => {
    setSelectedBus(bus);

    setSelectedRoute(null);
    setRouteError(null);

    // Reset passenger-specific information when
    // switching to another bus.
    setPassengerLocation(null);
    setPassengerLocationError(null);
  };

  const handleUsePassengerCurrentLocation = () => {
    if (!navigator.geolocation) {
      setPassengerLocationError(
        "Geolocation is not supported by this browser."
      );
      return;
    }

    setPassengerLocationLoading(true);
    setPassengerLocationError(null);

    navigator.geolocation.getCurrentPosition(
      (position) => {
        const latitude = position.coords.latitude;
        const longitude = position.coords.longitude;

        setPassengerLocation({
          placeId: "",
          placeName: "Current location",
          cityName: "",
          latitude,
          longitude,
        });

        setPassengerLocationLoading(false);
      },
      (error) => {
        console.error("Failed to get passenger location:", error);

        setPassengerLocationLoading(false);

        setPassengerLocationError(
          "Could not get your current location. Check browser permissions."
        );
      },
      {
        enableHighAccuracy: true,
        timeout: 10000,
        maximumAge: 30000,
      }
    );
  };

  const handleClearPassengerLocation = () => {
    setPassengerLocation(null);
    setPassengerLocationError(null);
  };

  // =========================================================
  // GENERATE SELECTED BUS ROUTE
  // =========================================================

  useEffect(() => {
    let isMounted = true;

    if (!selectedBus) {
      return;
    }

    async function generateSelectedBusRoute() {
      try {
        setRouteLoading(true);
        setRouteError(null);

        const origin = selectedBus.originLocation;
        const destination = selectedBus.destinationLocation;

        if (!origin || !destination) {
          throw new Error("Selected bus does not contain a complete route.");
        }

        const waypoints = [...(selectedBus.waypoints || [])]
          .sort((a, b) => (a.orderIndex || 0) - (b.orderIndex || 0))
          .map((waypoint) => waypoint.location)
          .filter(Boolean);

        const routePoints = [origin, ...waypoints, destination];

        const googleMaps = await loadGoogleMaps();

        if (!isMounted) {
          return;
        }

        const { Route: GoogleRoute } = await googleMaps.importLibrary("routes");

        const intermediates = routePoints.slice(1, -1).map((point) => ({
          location: {
            lat: Number(point.latitude),
            lng: Number(point.longitude),
          },
          via: true,
        }));

        const result = await GoogleRoute.computeRoutes({
          origin: {
            lat: Number(origin.latitude),
            lng: Number(origin.longitude),
          },

          destination: {
            lat: Number(destination.latitude),
            lng: Number(destination.longitude),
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

        if (!isMounted) {
          return;
        }

        setSelectedRoute({
          id: selectedBus.id,

          name: `${
            selectedBus.originCity ||
            origin.cityName ||
            origin.placeName ||
            "Origin"
          } → ${
            selectedBus.destinationCity ||
            destination.cityName ||
            destination.placeName ||
            "Destination"
          }`,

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

  // =========================================================
  // CLEAR BUS SEARCH
  // =========================================================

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

  // =========================================================
  // CURRENT LOCATION
  // =========================================================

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

  // =========================================================
  // WAYPOINT MANAGEMENT
  // =========================================================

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

  // =========================================================
  // SWAP PASSENGER JOURNEY
  // =========================================================

  const handleSwap = () => {
    const oldOrigin = originLocation;

    const oldDestination = destinationLocation;

    setOriginLocation(oldDestination);

    setDestinationLocation(oldOrigin);

    setSelectedRoute(null);
    setRouteError(null);
  };

  // =========================================================
  // CLEAR PASSENGER JOURNEY
  // =========================================================

  const handleClearJourney = () => {
    setOriginLocation(null);
    setDestinationLocation(null);

    setMiddleStops([]);
    setNewMiddleLocation(null);

    setSelectedRoute(null);
    setRouteError(null);
  };

  // =========================================================
  // SWITCH TABS
  // =========================================================

  const handleTabChange = (tab) => {
    setActiveTab(tab);

    setSelectedRoute(null);
    setRouteError(null);

    /*
     * Keep the entered values in each tab,
     * but prevent the old route from remaining
     * on the map while using another feature.
     */
  };

  // =========================================================
  // PASSENGER JOURNEY ROUTE
  // =========================================================

  useEffect(() => {
    let isMounted = true;

    // Only run this effect inside the journey tab.
    if (activeTab !== "journey") {
      return;
    }

    /*
     * A registered bus route must not override
     * the custom passenger route.
     */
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

        if (!isMounted) {
          return;
        }

        const { Route: GoogleRoute } = await googleMaps.importLibrary("routes");

        const waypoints = [...middleStops]
          .map((stop) => stop.location || stop)
          .filter(Boolean);

        const routePoints = [originLocation, ...waypoints, destinationLocation];

        const intermediates = routePoints.slice(1, -1).map((point) => ({
          location: {
            lat: Number(point.latitude),
            lng: Number(point.longitude),
          },

          via: true,
        }));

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

        if (!isMounted) {
          return;
        }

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

    generatePassengerRoute();

    return () => {
      isMounted = false;
    };
  }, [activeTab, originLocation, destinationLocation, middleStops]);

  // =========================================================
  // RENDER
  // =========================================================
  const liveSelectedBus = selectedBus
    ? buses.find((bus) => bus.id === selectedBus.id)
    : null;

  const debugSelectedRoute =
    selectedRoute && debugRouteConnection
      ? {
          ...selectedRoute,
          debugConnection: debugRouteConnection,
        }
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

      if (!Number.isFinite(routeLat) || !Number.isFinite(routeLng)) {
        continue;
      }

      const distance = haversineDistanceMeters(
        passengerLat,
        passengerLng,
        routeLat,
        routeLng
      );

      if (distance < nearestDistance) {
        nearestDistance = distance;

        nearestRoutePoint = {
          latitude: routeLat,
          longitude: routeLng,
        };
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
      passenger: {
        latitude: passengerLat,
        longitude: passengerLng,
      },
      nearestRoutePoint,
    });

    const ROUTE_PROXIMITY_LIMIT = 1000;

    if (nearestDistance > ROUTE_PROXIMITY_LIMIT) {
      setPassengerRouteWarning(
        "The bus does not seem to be travelling through your selected location."
      );
    } else {
      setPassengerRouteWarning(null);
    }
  }, [passengerLocation, selectedRoute]);

  useEffect(() => {
    let isMounted = true;

    /*
     * We need:
     * 1. Passenger's selected boarding location
     * 2. Live selected bus location
     * 3. Selected bus route
     */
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

    /*
     * Ignore invalid / uninitialized coordinates.
     */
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

    /*
     * Find the closest point on the selected bus route
     * to the passenger's selected boarding location.
     */
    let nearestDistance = Infinity;
    let nearestRoutePoint = null;

    for (const point of selectedRoute.path) {
      const routeLatitude = Number(point.latitude);
      const routeLongitude = Number(point.longitude);

      if (!Number.isFinite(routeLatitude) || !Number.isFinite(routeLongitude)) {
        continue;
      }

      const distance = haversineDistanceMeters(
        passengerLatitude,
        passengerLongitude,
        routeLatitude,
        routeLongitude
      );

      if (distance < nearestDistance) {
        nearestDistance = distance;

        nearestRoutePoint = {
          latitude: routeLatitude,
          longitude: routeLongitude,
        };
      }
    }

    if (!nearestRoutePoint) {
      setBusDistance(null);
      setBusEta(null);
      setBusEtaError("Could not find a point on the bus route.");
      setBusEtaLoading(false);
      return;
    }

    /*
     * Rate limit Google Routes requests.
     *
     * WebSocket updates may arrive every few seconds,
     * but we only ask Google for a new ETA every 10 seconds.
     */
    const now = Date.now();

    if (now - lastEtaRequestRef.current < 10000) {
      return;
    }

    lastEtaRequestRef.current = now;

    async function calculateBusArrival() {
      try {
        setBusEtaLoading(true);
        setBusEtaError(null);

        const googleMaps = await loadGoogleMaps();

        if (!isMounted) {
          return;
        }

        const { Route: GoogleRoute } = await googleMaps.importLibrary("routes");

        const result = await GoogleRoute.computeRoutes({
          /*
           * START:
           * Current live position of the bus
           */
          origin: {
            lat: busLatitude,
            lng: busLongitude,
          },

          /*
           * DESTINATION:
           * Closest point on the bus route to the
           * passenger's selected boarding location
           */
          destination: {
            lat: nearestRoutePoint.latitude,
            lng: nearestRoutePoint.longitude,
          },

          travelMode: "DRIVING",

          fields: ["distanceMeters", "durationMillis"],
        });

        if (!result.routes || result.routes.length === 0) {
          throw new Error("Google Routes returned no route.");
        }

        const route = result.routes[0];

        const distanceMeters = Number(route.distanceMeters || 0);
        const durationMillis = Number(route.durationMillis || 0);

        const distanceKm = distanceMeters / 1000;

        const totalMinutes = Math.max(1, Math.round(durationMillis / 60000));

        if (!isMounted) {
          return;
        }

        setBusDistance(`${distanceKm.toFixed(1)} km`);
        setBusEta(`${totalMinutes} min`);

        setBusEtaLoading(false);
        setBusEtaError(null);
      } catch (error) {
        console.error("Failed to calculate bus arrival:", error);

        if (!isMounted) {
          return;
        }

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
  }, [
    passengerLocation,
    selectedRoute,
    liveSelectedBus?.latitude,
    liveSelectedBus?.longitude,
  ]);
  return (
    <div className="user-dashboard-container">
      {/* ===================================================
          ROUTE PLANNER TOGGLE
          =================================================== */}

      <button
        type="button"
        onClick={() => setIsRoutePanelOpen((prev) => !prev)}
        className="user-route-panel-toggle"
      >
        <Compass size={16} />

        {isRoutePanelOpen ? "Hide Route Planner" : "Plan a Journey"}
      </button>

      {/* ===================================================
          SIDE PANEL
          =================================================== */}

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

          {/* =================================================
              TABS
              ================================================= */}

          <div className="user-planner-tabs">
            <button
              type="button"
              className={`user-planner-tab ${
                activeTab === "bus" ? "active" : ""
              }`}
              onClick={() => handleTabChange("bus")}
            >
              <Bus size={15} />
              Find a Bus
            </button>

            <button
              type="button"
              className={`user-planner-tab ${
                activeTab === "journey" ? "active" : ""
              }`}
              onClick={() => handleTabChange("journey")}
            >
              <Compass size={15} />
              Plan a Journey
            </button>
          </div>

          {/* =================================================
              TAB 1: FIND A BUS
              ================================================= */}

          {activeTab === "bus" && (
            <div className="user-tab-content">
              <div className="user-route-section-title">
                Find a registered bus
              </div>

              <div className="user-route-section-subtitle">
                Select the starting and destination cities of a registered bus.
              </div>

              {/* BUS ORIGIN */}

              <div className="user-bus-search-field">
                <label>Starting city</label>

                <div className="user-city-dropdown-wrapper">
                  <div className="user-city-input-box">
                    <MapPin size={15} color="#3b82f6" />

                    <input
                      type="text"
                      value={busOriginQuery}
                      onChange={(e) => {
                        const val = e.target.value;
                        setBusOriginQuery(val);
                        setSelectedBusOrigin("");
                        setSelectedBus(null);
                        setSelectedRoute(null);
                        setMatchingBuses([]);
                        setBusSearchError(null);
                        setShowBusOriginSuggestions(val.trim().length > 0);
                      }}
                      onFocus={() => {
                        if (busOriginQuery.trim().length > 0) {
                          setShowBusOriginSuggestions(true);
                        }
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Escape" || e.key === "Enter") {
                          setShowBusOriginSuggestions(false);
                        }
                      }}
                      placeholder="Type starting city... (e.g. Colombo)"
                      className="user-city-input"
                      autoComplete="off"
                    />

                    {busOriginQuery && (
                      <button
                        type="button"
                        onClick={() => {
                          setBusOriginQuery("");
                          setSelectedBusOrigin("");
                          setSelectedBus(null);
                          setSelectedRoute(null);
                          setMatchingBuses([]);
                          setBusSearchError(null);
                          setShowBusOriginSuggestions(false);
                        }}
                        className="user-input-clear-btn"
                      >
                        <X size={13} />
                      </button>
                    )}
                  </div>

                  {showBusOriginSuggestions &&
                    busOriginQuery.trim().length > 0 && (
                      <div className="user-dropdown-menu">
                        {filteredBusOrigins.length > 0 ? (
                          filteredBusOrigins.map((location, index) => (
                            <button
                              type="button"
                              key={`${location}-${index}`}
                              className={`user-dropdown-item ${
                                selectedBusOrigin === location ? "active" : ""
                              }`}
                              onClick={() => handleSelectBusOrigin(location)}
                            >
                              <MapPin size={14} color="#3b82f6" />
                              <span>{location}</span>
                            </button>
                          ))
                        ) : (
                          <div className="user-dropdown-empty">
                            No cities matching &quot;{busOriginQuery}&quot;
                          </div>
                        )}
                      </div>
                    )}
                </div>
              </div>

              {/* BUS DESTINATION */}

              <div className="user-bus-search-field">
                <label>Destination city</label>

                <div className="user-city-dropdown-wrapper">
                  <div className="user-city-input-box">
                    <Navigation size={15} color="#ec4899" />

                    <input
                      type="text"
                      value={busDestinationQuery}
                      onChange={(e) => {
                        const val = e.target.value;
                        setBusDestinationQuery(val);
                        setSelectedBusDestination("");
                        setSelectedBus(null);
                        setSelectedRoute(null);
                        setMatchingBuses([]);
                        setBusSearchError(null);
                        setShowBusDestinationSuggestions(val.trim().length > 0);
                      }}
                      onFocus={() => {
                        if (busDestinationQuery.trim().length > 0) {
                          setShowBusDestinationSuggestions(true);
                        }
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Escape" || e.key === "Enter") {
                          setShowBusDestinationSuggestions(false);
                        }
                      }}
                      placeholder="Type destination city... (e.g. Kandy)"
                      className="user-city-input"
                      autoComplete="off"
                    />

                    {busDestinationQuery && (
                      <button
                        type="button"
                        onClick={() => {
                          setBusDestinationQuery("");
                          setSelectedBusDestination("");
                          setSelectedBus(null);
                          setSelectedRoute(null);
                          setMatchingBuses([]);
                          setBusSearchError(null);
                          setShowBusDestinationSuggestions(false);
                        }}
                        className="user-input-clear-btn"
                      >
                        <X size={13} />
                      </button>
                    )}
                  </div>

                  {showBusDestinationSuggestions &&
                    busDestinationQuery.trim().length > 0 && (
                      <div className="user-dropdown-menu">
                        {filteredBusDestinations.length > 0 ? (
                          filteredBusDestinations.map((location, index) => (
                            <button
                              type="button"
                              key={`${location}-${index}`}
                              className={`user-dropdown-item ${
                                selectedBusDestination === location
                                  ? "active"
                                  : ""
                              }`}
                              onClick={() =>
                                handleSelectBusDestination(location)
                              }
                            >
                              <Navigation size={14} color="#ec4899" />
                              <span>{location}</span>
                            </button>
                          ))
                        ) : (
                          <div className="user-dropdown-empty">
                            No cities matching &quot;{busDestinationQuery}&quot;
                          </div>
                        )}
                      </div>
                    )}
                </div>
              </div>

              {/* SEARCH STATUS */}

              {busSearchLoading && (
                <div className="user-route-loading">
                  Searching registered buses...
                </div>
              )}

              {/* MATCHING BUSES LIST (ONLY SHOWN WHEN SEARCHED) */}

              {(selectedBusOrigin ||
                busOriginQuery ||
                selectedBusDestination ||
                busDestinationQuery) && (
                <div className="user-matching-buses">
                  <div className="user-route-section-title">
                    Matching buses ({displayBuses.length})
                  </div>

                  <div className="user-route-section-subtitle">
                    Select a bus to track its real-time GPS location and route.
                  </div>

                  {displayBuses.length > 0 ? (
                    displayBuses.map((bus) => {
                      const isLive = buses.some(
                        (b) => b.id === bus.id && b.active !== false
                      );
                      return (
                        <button
                          type="button"
                          key={bus.id}
                          className={`user-matching-bus-card ${
                            selectedBus?.id === bus.id ? "selected" : ""
                          }`}
                          onClick={() => handleSelectBus(bus)}
                        >
                          <div className="user-matching-bus-header">
                            <div className="user-matching-bus-number">
                              <Bus size={15} color="#38bdf8" />
                              {bus.plateNumber || bus.id}
                            </div>

                            <span
                              className={`user-bus-status-label ${
                                isLive ? "live" : ""
                              }`}
                            >
                              {isLive ? "Live GPS" : "Registered"}
                            </span>
                          </div>

                          <div className="user-matching-bus-route">
                            {bus.originCity ||
                              bus.originLocation?.cityName ||
                              "Origin"}
                            {" → "}
                            {bus.destinationCity ||
                              bus.destinationLocation?.cityName ||
                              "Destination"}
                          </div>

                          <div className="user-matching-bus-route-number">
                            Route {bus.routeNumber || "—"}
                          </div>
                        </button>
                      );
                    })
                  ) : (
                    <div
                      className="user-dropdown-empty"
                      style={{ padding: "1rem", textAlign: "center" }}
                    >
                      No active buses found matching your search.
                    </div>
                  )}
                </div>
              )}

              {(selectedBusOrigin ||
                busOriginQuery ||
                selectedBusDestination ||
                busDestinationQuery) && (
                <button
                  type="button"
                  onClick={handleClearBusSearch}
                  className="user-clear-filter-btn"
                >
                  <X size={12} />
                  Clear search
                </button>
              )}

              {selectedBus && (
                <div className="user-selected-bus-details">
                  {/* BUS HEADER */}
                  <div className="user-selected-bus-header">
                    <div className="user-selected-bus-status-icon">
                      <Bus size={16} />
                    </div>

                    <div className="user-selected-bus-heading">
                      <strong>
                        {selectedBus.plateNumber || selectedBus.id}
                      </strong>

                      <span>Route {selectedBus.routeNumber || "—"}</span>
                    </div>

                    <span
                      className={
                        liveSelectedBus ? "user-bus-online" : "user-bus-offline"
                      }
                    >
                      {passengerRouteWarning && (
                        <div className="user-route-warning">
                          <MapPin size={15} />

                          <div>
                            <strong>Location is outside the bus route</strong>

                            <span>{passengerRouteWarning}</span>

                            {passengerRouteDistance !== null && (
                              <small>
                                Your location is approximately{" "}
                                {(passengerRouteDistance / 1000).toFixed(1)} km
                                from the bus route.
                              </small>
                            )}
                          </div>
                        </div>
                      )}
                      {liveSelectedBus ? "LIVE" : "OFFLINE"}
                    </span>
                  </div>

                  {/* ROUTE */}
                  <div className="user-selected-bus-route">
                    <span>
                      {selectedBus.originCity ||
                        selectedBus.originLocation?.cityName ||
                        "Origin"}
                    </span>

                    <span className="user-selected-bus-route-arrow">→</span>

                    <span>
                      {selectedBus.destinationCity ||
                        selectedBus.destinationLocation?.cityName ||
                        "Destination"}
                    </span>
                  </div>

                  {/* PASSENGER LOCATION */}
                  <div className="user-bus-arrival-section">
                    <div className="user-route-section-title">Bus arrival</div>

                    <div className="user-route-section-subtitle">
                      Choose your location to see how far the bus is from you.
                    </div>

                    <button
                      type="button"
                      onClick={handleUsePassengerCurrentLocation}
                      disabled={passengerLocationLoading}
                      className="user-current-location-btn"
                    >
                      <LocateFixed size={14} />

                      {passengerLocationLoading
                        ? "Locating you..."
                        : "Use my current location"}
                    </button>

                    <NominatimPlacePicker
                      value={passengerLocation}
                      placeholder="Or search your location..."
                      onSelect={(location) => {
                        setPassengerLocation(location);
                        setPassengerLocationError(null);
                      }}
                    />

                    {passengerLocation && (
                      <div className="user-passenger-location-selected">
                        <div>
                          <strong>
                            {passengerLocation.placeName || "Selected location"}
                          </strong>

                          <span>
                            {Number(passengerLocation.latitude).toFixed(5)},{" "}
                            {Number(passengerLocation.longitude).toFixed(5)}
                          </span>
                        </div>

                        <button
                          type="button"
                          onClick={handleClearPassengerLocation}
                          className="user-waypoint-remove-btn"
                        >
                          <X size={13} />
                        </button>
                      </div>
                    )}

                    {passengerLocationError && (
                      <div className="user-route-error">
                        {passengerLocationError}
                      </div>
                    )}
                  </div>

                  {/* LIVE BUS INFORMATION */}
                  <div className="user-live-bus-info">
                    <div className="user-live-bus-info-row">
                      <span>Distance to boarding point</span>

                      <strong>
                        {busEtaLoading
                          ? "Calculating..."
                          : busDistance || "Waiting..."}
                      </strong>
                    </div>

                    <div className="user-live-bus-info-row">
                      <span>Estimated arrival</span>

                      <strong>
                        {busEtaLoading
                          ? "Calculating..."
                          : busEta || "Waiting..."}
                      </strong>
                    </div>

                    {busEtaError && (
                      <div className="user-route-error">{busEtaError}</div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* =================================================
              TAB 2: PLAN JOURNEY
              ================================================= */}

          {activeTab === "journey" && (
            <div className="user-tab-content">
              <div className="user-route-section-title">
                Plan your own journey
              </div>

              <div className="user-route-section-subtitle">
                Choose your starting point, add optional middle locations, and
                select your destination.
              </div>

              {/* START */}

              <div className="user-route-location-section">
                <label>Starting location</label>

                <NominatimPlacePicker
                  value={originLocation}
                  placeholder="Search starting location..."
                  onSelect={(location) => {
                    setOriginLocation(location);

                    setSelectedRoute(null);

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
              </div>

              {/* MIDDLE LOCATIONS */}

              <div className="user-route-waypoints-section">
                <div className="user-route-section-title">Middle locations</div>

                <div className="user-route-section-subtitle">
                  Add places your journey should pass through.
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

              {/* DESTINATION */}

              <div className="user-route-location-section">
                <label>Destination</label>

                <NominatimPlacePicker
                  value={destinationLocation}
                  placeholder="Search destination..."
                  onSelect={(location) => {
                    setDestinationLocation(location);

                    setSelectedRoute(null);

                    setRouteError(null);
                  }}
                />
              </div>

              {/* SWAP */}

              <button
                type="button"
                onClick={handleSwap}
                className="user-swap-btn"
              >
                <ArrowLeftRight size={15} />
                Swap
              </button>

              {/* ROUTE STATUS */}

              {routeLoading && (
                <div className="user-route-loading">
                  Calculating road route...
                </div>
              )}

              {routeError && (
                <div className="user-route-error">{routeError}</div>
              )}

              {selectedRoute && activeTab === "journey" && (
                <div className="user-route-status-bar">
                  <div className="user-route-info-badge">
                    <Compass size={14} />

                    <span>{selectedRoute.name}</span>
                  </div>

                  <button
                    type="button"
                    onClick={handleClearJourney}
                    className="user-clear-filter-btn"
                  >
                    <X size={12} />
                    Clear Journey
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ===================================================
          MAIN MAP
          =================================================== */}

      <BusMap
        buses={
          liveSelectedBus
            ? [liveSelectedBus]
            : selectedBus
            ? []
            : displayBuses.filter((b) => b.latitude && b.longitude)
        }
        selectedRoute={debugSelectedRoute}
      />

      {/* ===================================================
          OWNER PORTAL
          =================================================== */}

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
