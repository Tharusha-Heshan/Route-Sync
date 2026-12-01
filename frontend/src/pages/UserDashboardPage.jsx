import React, { useEffect, useMemo, useRef, useState } from "react";
import { loadGoogleMaps } from "../lib/loadGoogleMaps";
import { decodePolyline } from "../lib/routeDirections";
import BusMap from "../components/common/BusMap";
import { useWebSocket } from "../hooks/useWebSocket";
import { BusFront, Route, Wrench, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import AppTopbar from "../components/common/AppTopbar";
import { haversineDistanceMeters, getBusProgress, compareByProgress, withTrafficEta } from "../lib/busProgress";

import BusSearchTab from "../components/user/BusSearchTab";
import LiveTrackingCard from "../components/user/LiveTrackingCard";
import JourneyPlannerTab from "../components/user/JourneyPlannerTab";
import { computeH3CellsForPath, computeMultiLevelH3Layers } from "../lib/h3Transit";
import "./UserDashboardPage.css";

export default function UserDashboard() {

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
  const [devMenuOpen, setDevMenuOpen] = useState(false);
  // Traffic-aware arrival for the opened bus: { key, minutes, remainingMetersAtRequest }
  const [trafficEta, setTrafficEta] = useState(null);
  const lastTrafficRequestRef = useRef({ key: "", at: 0 });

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
  const [passengerRouteDistance, setPassengerRouteDistance] = useState(null);
  const [passengerRouteWarning, setPassengerRouteWarning] = useState(null);

  // Passenger Journey Planner (Multi-Transit & Sorting) State
  const [pickupLocation, setPickupLocation] = useState(null);
  const [dropoffLocation, setDropoffLocation] = useState(null);
  const [pinPickerMode, setPinPickerMode] = useState(null); // 'pickup' | 'dropoff' | 'stop' | null
  const [journeyPlans, setJourneyPlans] = useState([]);
  const [journeyLoading, setJourneyLoading] = useState(false);
  const [journeyError, setJourneyError] = useState(null);
  const [selectedJourneyPlan, setSelectedJourneyPlan] = useState(null);
  const [sortBy, setSortBy] = useState("RECOMMENDED");
  const [selectedDirectRoute, setSelectedDirectRoute] = useState(null); // Backward compatibility for dev metrics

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
        routePolyline: liveBus.routePolyline || bus.routePolyline,
        noStopRanges: bus.noStopRanges,
        noStopPathPoints: bus.noStopPathPoints,
        isLive,
        hasLiveLocation: isValidLocation,
      };
    });

    return mergedBuses
      .map((bus) => ({ ...bus, progress: getBusProgress(bus, passengerLocation) }))
      .sort(compareByProgress);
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
          setBusSearchError(null);
        }
      } catch (error) {
        console.error("Failed to search registered buses:", error);
        if (isMounted) {
          setMatchingBuses([]);
          setSelectedBus(null);
          setSelectedRoute(null);
          setBusSearchError("Could not load buses. Check your connection and try again");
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
      setPassengerLocationError("This browser cannot share your location. Search for a place instead");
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
        setPassengerLocationError("Location access was blocked. Allow it in your browser or search for a place");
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

  // Find a bus: on phones the planner sheet covers the map, so tuck it away while pinning
  const isNarrowScreen = () => window.matchMedia("(max-width: 768px)").matches;
  const setStopPinMode = (mode) => {
    setPinPickerMode(mode);
    if (isNarrowScreen()) setIsRoutePanelOpen(!mode);
  };

  // Find a bus: the passenger pins (or drags) their stop on the map
  const handleStopPinned = async ({ lat, lng }) => {
    setPassengerLocation({
      placeId: `pin-${Date.now()}`,
      placeName: "Finding the address",
      cityName: "",
      latitude: lat,
      longitude: lng,
    });
    setPassengerLocationError(null);
    setPinPickerMode(null);
    if (isNarrowScreen()) setIsRoutePanelOpen(true);

    const loc = await reverseGeocodePin(lat, lng);
    setPassengerLocation(loc);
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
      setJourneyError("Geolocation is not supported by this browser.");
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
        setJourneyError("Could not get your current location. Check browser location permissions.");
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
    setJourneyPlans([]);
    setSelectedJourneyPlan(null);
    setSelectedDirectRoute(null);
    setSelectedRoute(null);
    setJourneyError(null);
  };

  const handleTabChange = (tab) => {
    setActiveTab(tab);
    setPinPickerMode(null);
    if (tab === "bus") {
      setSelectedJourneyPlan(null);
      setSelectedDirectRoute(null);
      setSelectedRoute(null);
    } else if (tab === "journey") {
      setSelectedBus(null);
      if (selectedJourneyPlan) {
        handleSelectJourneyPlan(selectedJourneyPlan);
      } else if (journeyPlans.length > 0) {
        handleSelectJourneyPlan(journeyPlans[0]);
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
                color: "#FF9F1C",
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
          color: "#FF9F1C",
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

  // Multi-Transit Journey Plan Selection & Map Setup
  const handleSelectJourneyPlan = (plan) => {
    setSelectedJourneyPlan(plan);
    if (!plan) {
      setSelectedRoute(null);
      setSelectedDirectRoute(null);
      return;
    }

    try {
      const segments = [];
      const stopMarkers = [];
      const allPointsForH3 = [];

      let firstBoardLat = null;
      let firstBoardLng = null;

      (plan.legs || []).forEach((leg, idx) => {
        if (leg.legType === "TRANSIT") {
          let path = [];
          if (leg.polyline) {
            const poly = leg.polyline.trim();
            if (poly.startsWith("[") && poly.endsWith("]")) {
              path = JSON.parse(poly);
            } else {
              path = decodePolyline(poly);
            }
          }

          if (path.length > 0) {
            segments.push({
              type: "TRANSIT",
              path,
              color: leg.color || "#FF9F1C",
              routeNumber: leg.routeNumber,
            });
            allPointsForH3.push(...path);
          }

          if (firstBoardLat === null) {
            firstBoardLat = leg.fromLat;
            firstBoardLng = leg.fromLng;
          }

          // Boarding stop marker for this transit leg
          const isInitialBoard = stopMarkers.length === 0;
          const fromLat = Number(leg.fromLat);
          const fromLng = Number(leg.fromLng);
          if (Number.isFinite(fromLat) && Number.isFinite(fromLng) && (fromLat !== 0 || fromLng !== 0)) {
            stopMarkers.push({
              lat: fromLat,
              lng: fromLng,
              name: `${isInitialBoard ? "Board" : "Change to"} ${leg.routeNumber} at ${leg.fromName || "the stop"}`,
              type: isInitialBoard ? "origin" : "transfer",
              details: `Towards ${leg.toName}`,
            });
          }

          // Check if this is the final transit leg
          const isLastTransit = !plan.legs.slice(idx + 1).some((l) => l.legType === "TRANSIT");
          if (isLastTransit) {
            const toLat = Number(leg.toLat);
            const toLng = Number(leg.toLng);
            if (Number.isFinite(toLat) && Number.isFinite(toLng) && (toLat !== 0 || toLng !== 0)) {
              stopMarkers.push({
                lat: toLat,
                lng: toLng,
                name: `Get off ${leg.routeNumber} at ${leg.toName || "the stop"}`,
                type: "destination",
                details: `Last bus stop of the trip`,
              });
            }
          }
        } else if (leg.legType === "WALK" && idx > 0 && idx < plan.legs.length - 1) {
          // Transfer walking connection between buses
          const wFromLat = Number(leg.fromLat);
          const wFromLng = Number(leg.fromLng);
          const wToLat = Number(leg.toLat);
          const wToLng = Number(leg.toLng);

          if (
            Number.isFinite(wFromLat) && Number.isFinite(wFromLng) && (wFromLat !== 0 || wFromLng !== 0) &&
            Number.isFinite(wToLat) && Number.isFinite(wToLng) && (wToLat !== 0 || wToLng !== 0)
          ) {
            const transferPath = [
              { lat: wFromLat, lng: wFromLng },
              { lat: wToLat, lng: wToLng },
            ];
            segments.push({
              type: "WALK",
              path: transferPath,
              isTransferWalk: true,
              color: "#f59e0b",
            });
            allPointsForH3.push(...transferPath);

            stopMarkers.push({
              lat: wFromLat,
              lng: wFromLng,
              name: `Transfer: ${leg.fromName || "Interchange"}`,
              type: "transfer",
              details: `Walk ~${leg.distanceMeters}m to board next bus`,
            });
          }
        }
      });

      // Construct backward-compatible direct route object for dev metrics panel if 0-transfer
      if (plan.transfers === 0 && plan.legs && plan.legs.length >= 2) {
        const tLeg = plan.legs.find((l) => l.legType === "TRANSIT");
        if (tLeg) {
          setSelectedDirectRoute({
            busId: tLeg.busId,
            routeNumber: tLeg.routeNumber,
            plateNumber: tLeg.plateNumber,
            originCity: plan.title,
            destinationCity: tLeg.toName,
            boardStopName: tLeg.fromName,
            boardStopLat: tLeg.fromLat,
            boardStopLng: tLeg.fromLng,
            pickupWalkMeters: plan.legs[0]?.distanceMeters || 0,
            pickupDistanceLevel: 0,
            pickupHex: "Direct",
            alightStopName: tLeg.toName,
            alightStopLat: tLeg.toLat,
            alightStopLng: tLeg.toLng,
            dropoffWalkMeters: plan.legs[plan.legs.length - 1]?.distanceMeters || 0,
            dropoffDistanceLevel: 0,
            dropoffHex: "Direct",
            totalWalkMeters: plan.totalWalkMeters,
            hasLiveBus: tLeg.hasLiveBus,
            boardPolylineIndex: tLeg.startPolylineIndex,
            alightPolylineIndex: tLeg.endPolylineIndex,
            totalPolylinePoints: 0,
          });
        }
      } else {
        setSelectedDirectRoute(null);
      }

      setSelectedRoute({
        id: plan.id,
        name: plan.title,
        color: plan.primaryColor || "#FF9F1C",
        path: allPointsForH3,
        segments,
        stopMarkers,
        distanceMeters: null,
        durationMillis: null,
      });
    } catch (err) {
      console.error("Failed to assemble journey route on map:", err);
    }
  };

  // 8. Query Multi-Transit Journey Plans whenever Pickup, Dropoff, or Sort Option changes
  useEffect(() => {
    let isMounted = true;
    if (activeTab !== "journey") return;

    if (!pickupLocation || !dropoffLocation) {
      setJourneyPlans([]);
      setJourneyLoading(false);
      setJourneyError(null);
      setSelectedJourneyPlan(null);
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

    async function searchJourneyPlans() {
      try {
        setJourneyLoading(true);
        setJourneyError(null);

        const url = `/api/journey/plan?originLat=${pLat}&originLng=${pLng}&destLat=${dLat}&destLng=${dLng}&sortBy=${sortBy}`;
        const response = await fetch(url);
        if (!isMounted) return;

        if (!response.ok) {
          throw new Error(`Journey service returned ${response.status}`);
        }

        const options = await response.json();
        if (!isMounted) return;

        const results = Array.isArray(options) ? options : [];
        setJourneyPlans(results);
        setJourneyLoading(false);

        if (results.length > 0) {
          handleSelectJourneyPlan(results[0]);
        } else {
          setSelectedJourneyPlan(null);
          setSelectedDirectRoute(null);
          setSelectedRoute(null);
        }
      } catch (err) {
        console.error("Failed to query journey plans:", err);
        if (isMounted) {
          setJourneyPlans([]);
          setJourneyError("Could not plan this trip. Try another start or end point");
          setJourneyLoading(false);
        }
      }
    }

    searchJourneyPlans();
    return () => {
      isMounted = false;
    };
  }, [
    activeTab,
    pickupLocation?.latitude,
    pickupLocation?.longitude,
    dropoffLocation?.latitude,
    dropoffLocation?.longitude,
    sortBy,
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

  // Memoized so the map doesn't redraw the whole route on every re-render (e.g. each live bus tick).
  const debugSelectedRoute = useMemo(
    () =>
      selectedRoute && debugRouteConnection
        ? { ...selectedRoute, debugConnection: debugRouteConnection }
        : selectedRoute,
    [selectedRoute, debugRouteConnection]
  );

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
      setPassengerRouteWarning("This bus does not pass your location.");
    } else {
      setPassengerRouteWarning(null);
    }
  }, [passengerLocation, selectedRoute]);

  // 10. Where the opened bus is relative to the passenger's stop (computed locally along the route)
  const selectedBusProgress = useMemo(() => {
    if (!selectedBus) return getBusProgress(null, null);
    const merged = liveSelectedBus
      ? {
          ...selectedBus,
          ...liveSelectedBus,
          isLive: true,
          routePolyline: liveSelectedBus.routePolyline || selectedBus.routePolyline,
          noStopRanges: selectedBus.noStopRanges,
          noStopPathPoints: selectedBus.noStopPathPoints,
        }
      : { ...selectedBus, isLive: false };
    return getBusProgress(merged, passengerLocation);
  }, [selectedBus, liveSelectedBus, passengerLocation]);

  // 11. Traffic-aware ETA from Google for the opened bus while it is still on its way.
  // Distance-based progress stays the source of truth for passed / arriving.
  const TRAFFIC_REFRESH_MS = 20000;
  const stopPoint = selectedBusProgress.stopPoint;
  const trafficKey =
    selectedBus && stopPoint ? `${selectedBus.id}|${stopPoint.latitude},${stopPoint.longitude}` : "";
  const isOnItsWay = selectedBusProgress.status === "approaching" || selectedBusProgress.status === "soon";

  useEffect(() => {
    if (!isOnItsWay || !trafficKey || !liveSelectedBus) return;

    const now = Date.now();
    const last = lastTrafficRequestRef.current;
    if (last.key === trafficKey && now - last.at < TRAFFIC_REFRESH_MS) return;
    lastTrafficRequestRef.current = { key: trafficKey, at: now };

    let isMounted = true;
    const remainingMetersAtRequest = selectedBusProgress.remainingMeters;
    const origin = { lat: Number(liveSelectedBus.latitude), lng: Number(liveSelectedBus.longitude) };
    const destination = { lat: stopPoint.latitude, lng: stopPoint.longitude };

    (async () => {
      try {
        const googleMaps = await loadGoogleMaps();
        const { Route: GoogleRoute } = await googleMaps.importLibrary("routes");
        const result = await GoogleRoute.computeRoutes({
          origin,
          destination,
          travelMode: "DRIVING",
          routingPreference: "TRAFFIC_AWARE",
          fields: ["durationMillis"],
        });
        const durationMillis = Number(result?.routes?.[0]?.durationMillis);
        if (!isMounted) return;
        if (!Number.isFinite(durationMillis) || durationMillis <= 0) {
          setTrafficEta(null);
          return;
        }
        setTrafficEta({
          key: trafficKey,
          minutes: durationMillis / 60000,
          remainingMetersAtRequest,
        });
      } catch (error) {
        // Fall back to the distance-based estimate.
        console.warn("Traffic-aware ETA unavailable:", error);
        if (isMounted) setTrafficEta(null);
      }
    })();

    return () => {
      isMounted = false;
    };
    // Re-evaluate as the bus moves; the ref throttles actual requests.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOnItsWay, trafficKey, liveSelectedBus?.latitude, liveSelectedBus?.longitude]);

  const openedBusProgress = useMemo(() => {
    // Only use a traffic estimate made for this bus and this stop.
    return trafficEta && trafficEta.key === trafficKey
      ? withTrafficEta(selectedBusProgress, trafficEta)
      : selectedBusProgress;
  }, [selectedBusProgress, trafficEta, trafficKey]);

  // The list uses the refined estimate for the opened bus so both views agree.
  const listBuses = useMemo(() => {
    if (!selectedBus) return displayBuses;
    return displayBuses
      .map((b) => (b.id === selectedBus.id ? { ...b, progress: openedBusProgress } : b))
      .sort(compareByProgress);
  }, [displayBuses, selectedBus, openedBusProgress]);

  const handleBackToBuses = () => {
    setSelectedBus(null);
    setSelectedRoute(null);
  };

  const showDevControls = Boolean(selectedRoute || selectedDirectRoute);

  return (
    <div className="passenger-shell">
      <AppTopbar connection={status}>
        <button
          type="button"
          onClick={() => setIsRoutePanelOpen((prev) => !prev)}
          className="ui-icon-btn"
          aria-label={isRoutePanelOpen ? "Hide planner" : "Show planner"}
          aria-pressed={isRoutePanelOpen}
          title={isRoutePanelOpen ? "Hide planner" : "Show planner"}
        >
          {isRoutePanelOpen ? <PanelLeftClose size={18} /> : <PanelLeftOpen size={18} />}
        </button>
      </AppTopbar>

      <div className="passenger-body">
        <aside className={`passenger-panel ${isRoutePanelOpen ? "" : "is-collapsed"}`} aria-label="Trip planner">
          <div className="passenger-panel-head">
            <div className="ui-segmented" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "bus"}
                onClick={() => {
                  handleTabChange("bus");
                  setIsRoutePanelOpen(true);
                }}
              >
                <BusFront size={16} />
                Find a bus
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "journey"}
                onClick={() => {
                  handleTabChange("journey");
                  setIsRoutePanelOpen(true);
                }}
              >
                <Route size={16} />
                Plan a journey
              </button>
            </div>
          </div>

          <div className="passenger-panel-scroll">
            {activeTab === "bus" &&
              (selectedBus ? (
                <LiveTrackingCard
                  selectedBus={selectedBus}
                  liveSelectedBus={liveSelectedBus}
                  passengerLocation={passengerLocation}
                  pinPickerMode={pinPickerMode}
                  setPinPickerMode={setStopPinMode}
                  passengerLocationLoading={passengerLocationLoading}
                  passengerLocationError={passengerLocationError}
                  passengerRouteWarning={passengerRouteWarning}
                  passengerRouteDistance={passengerRouteDistance}
                  progress={openedBusProgress}
                  handleUsePassengerCurrentLocation={handleUsePassengerCurrentLocation}
                  handleClearPassengerLocation={handleClearPassengerLocation}
                  setPassengerLocation={setPassengerLocation}
                  setPassengerLocationError={setPassengerLocationError}
                  onBack={handleBackToBuses}
                />
              ) : (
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
                  busSearchError={busSearchError}
                  passengerLocation={passengerLocation}
                  passengerLocationLoading={passengerLocationLoading}
                  passengerLocationError={passengerLocationError}
                  handleUsePassengerCurrentLocation={handleUsePassengerCurrentLocation}
                  handleClearPassengerLocation={handleClearPassengerLocation}
                  setPassengerLocation={setPassengerLocation}
                  setPassengerLocationError={setPassengerLocationError}
                  displayBuses={listBuses}
                  selectedBus={selectedBus}
                  handleSelectBus={handleSelectBus}
                />
              ))}

            {activeTab === "journey" && (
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
                journeyPlans={journeyPlans}
                journeyLoading={journeyLoading}
                journeyError={journeyError}
                selectedJourneyPlan={selectedJourneyPlan}
                handleSelectJourneyPlan={handleSelectJourneyPlan}
                sortBy={sortBy}
                setSortBy={setSortBy}
              />
            )}
          </div>
        </aside>

        <main className="passenger-map">
          <BusMap
            buses={
              liveSelectedBus
                ? openedBusProgress.status === "passed"
                  ? []
                  : [liveSelectedBus]
                : selectedBus
                ? []
                : activeTab === "journey" && selectedJourneyPlan
                ? buses.filter((b) =>
                    selectedJourneyPlan.legs?.some(
                      (l) => l.busId === b.id || l.routeNumber === b.routeNumber
                    )
                  )
                : listBuses.filter((b) => b.hasLiveLocation && b.progress?.status !== "passed")
            }
            selectedRoute={debugSelectedRoute}
            h3Layers={h3Layers}
            showH3Hexagons={showH3Hexagons}
            pickupLocation={activeTab === "bus" ? passengerLocation : pickupLocation}
            dropoffLocation={activeTab === "bus" ? null : dropoffLocation}
            pinPickerMode={pinPickerMode}
            onPickupPinned={activeTab === "bus" ? handleStopPinned : handlePickupPinned}
            onDropoffPinned={handleDropoffPinned}
            directJourney={selectedDirectRoute}
            devMode={devMode}
          />

          {showDevControls && (
            <div className="dev-dock">
              {devMenuOpen && (
                <div className="dev-menu ui-floating" role="dialog" aria-label="Developer tools">
                  <div className="ui-eyebrow">Developer</div>

                  {selectedRoute && h3Layers && (
                    <button
                      type="button"
                      className="dev-menu-row"
                      role="switch"
                      aria-checked={showH3Hexagons}
                      onClick={() => setShowH3Hexagons((prev) => !prev)}
                    >
                      <span>
                        Coverage hexagons
                        <span className="ui-hint">Walking reach around the route</span>
                      </span>
                      <span className="ui-switch" aria-checked={showH3Hexagons} />
                    </button>
                  )}

                  <button
                    type="button"
                    className="dev-menu-row"
                    role="switch"
                    aria-checked={devMode}
                    onClick={() => setDevMode((prev) => !prev)}
                  >
                    <span>
                      Road snapping inspector
                      <span className="ui-hint">Where trips join the road</span>
                    </span>
                    <span className="ui-switch" aria-checked={devMode} />
                  </button>

                  {selectedRoute && h3Layers && showH3Hexagons && (
                    <ul className="dev-legend">
                      <li>
                        <span className="dev-swatch dist0" />
                        On the route
                        <span className="ui-mono ui-muted">{h3Layers.dist0?.length || 0}</span>
                      </li>
                      <li>
                        <span className="dev-swatch dist1" />
                        Within 300 m
                        <span className="ui-mono ui-muted">{h3Layers.dist1?.length || 0}</span>
                      </li>
                      <li>
                        <span className="dev-swatch dist2" />
                        Within 600 m
                        <span className="ui-mono ui-muted">{h3Layers.dist2?.length || 0}</span>
                      </li>
                    </ul>
                  )}
                </div>
              )}

              <button
                type="button"
                onClick={() => setDevMenuOpen((prev) => !prev)}
                className={`ui-btn ui-btn--secondary ui-btn--sm dev-dock-btn ${devMenuOpen ? "is-open" : ""}`}
                aria-expanded={devMenuOpen}
              >
                <Wrench size={14} />
                Developer
              </button>
            </div>
          )}

          {devMode && selectedDirectRoute && (
            <section className="dev-inspector ui-floating ui-enter" aria-label="Road snapping inspector">
              <header className="dev-inspector-head">
                <span className="ui-section-title">Road snapping</span>
                <span className="ui-tag">
                  {(selectedDirectRoute.travelDirection || "FORWARD") === "REVERSE" ? "Reverse" : "Forward"}
                </span>
              </header>

              <div className="dev-inspector-route">
                <span className="ui-plate ui-plate--sm">{selectedDirectRoute.routeNumber}</span>
                <span>
                  {selectedDirectRoute.originCity} to {selectedDirectRoute.destinationCity}
                </span>
              </div>

              <div className="ui-kv">
                <div className="ui-kv-row">
                  <span>Ride distance</span>
                  <span>{selectedDirectRoute.rideDistanceKm > 0 ? `${selectedDirectRoute.rideDistanceKm} km` : "—"}</span>
                </div>
                <div className="ui-kv-row">
                  <span>Vertices travelled</span>
                  <span>
                    {Math.abs(selectedDirectRoute.alightPolylineIndex - selectedDirectRoute.boardPolylineIndex)}
                  </span>
                </div>
                <div className="ui-kv-row">
                  <span>GPS</span>
                  <span className="ui-status">
                    <span className={`ui-dot ${selectedDirectRoute.hasLiveBus ? "ui-dot--live" : "ui-dot--off"}`} />
                    {selectedDirectRoute.hasLiveBus ? "Live" : "Static route"}
                  </span>
                </div>
              </div>

              {[
                {
                  title: "Boarding",
                  index: selectedDirectRoute.boardPolylineIndex,
                  lat: selectedDirectRoute.boardStopLat,
                  lng: selectedDirectRoute.boardStopLng,
                  walkLabel: "Walk to road",
                  walk: selectedDirectRoute.pickupWalkMeters,
                  hex: selectedDirectRoute.pickupHex,
                  level: selectedDirectRoute.pickupDistanceLevel,
                },
                {
                  title: "Drop-off",
                  index: selectedDirectRoute.alightPolylineIndex,
                  lat: selectedDirectRoute.alightStopLat,
                  lng: selectedDirectRoute.alightStopLng,
                  walkLabel: "Walk to destination",
                  walk: selectedDirectRoute.dropoffWalkMeters,
                  hex: selectedDirectRoute.dropoffHex,
                  level: selectedDirectRoute.dropoffDistanceLevel,
                },
              ].map((p) => (
                <div key={p.title} className="dev-inspector-group">
                  <div className="ui-eyebrow">{p.title}</div>
                  <div className="ui-kv">
                    <div className="ui-kv-row">
                      <span>Snapped vertex</span>
                      <span className="ui-mono">
                        #{p.index} of {selectedDirectRoute.totalPolylinePoints}
                      </span>
                    </div>
                    <div className="ui-kv-row">
                      <span>Road point</span>
                      <span className="ui-mono">
                        {p.lat?.toFixed(5)}, {p.lng?.toFixed(5)}
                      </span>
                    </div>
                    <div className="ui-kv-row">
                      <span>{p.walkLabel}</span>
                      <span>{p.walk} m</span>
                    </div>
                    <div className="ui-kv-row">
                      <span>H3 cell</span>
                      <span className="ui-mono">
                        {p.hex} · L{p.level}
                      </span>
                    </div>
                  </div>
                </div>
              ))}
            </section>
          )}
        </main>
      </div>
    </div>
  );
}
