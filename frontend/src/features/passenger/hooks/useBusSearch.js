import { useEffect, useMemo, useRef, useState } from "react";
import { getDestinationCities, getOriginCities, searchBuses } from "@/api/buses";
import { getBusProgress, compareByProgress } from "@/features/passenger/lib/busProgress";

/**
 * Find a bus: origin/destination city pickers with suggestions, and the buses registered for
 * the chosen pair (re-polled every 5 s) merged with live positions and sorted by arrival.
 *
 * @param buses             live buses from the WebSocket
 * @param passengerLocation the passenger's stop, for each bus's progress
 * @param resetSelection    (includeRoute) => void; called when the results change so an opened
 *                          bus (and, with includeRoute, its drawn route) is closed
 */
export function useBusSearch({ buses, passengerLocation, resetSelection }) {
  const [busOriginQuery, setBusOriginQuery] = useState("");
  const [busDestinationQuery, setBusDestinationQuery] = useState("");
  const [selectedBusOrigin, setSelectedBusOrigin] = useState("");
  const [selectedBusDestination, setSelectedBusDestination] = useState("");
  const [availableBusOrigins, setAvailableBusOrigins] = useState([]);
  const [availableBusDestinations, setAvailableBusDestinations] = useState([]);
  const [showBusOriginSuggestions, setShowBusOriginSuggestions] = useState(false);
  const [showBusDestinationSuggestions, setShowBusDestinationSuggestions] = useState(false);
  const [matchingBuses, setMatchingBuses] = useState([]);
  const [busSearchLoading, setBusSearchLoading] = useState(false);
  const [busSearchError, setBusSearchError] = useState(null);

  const resetSelectionRef = useRef(resetSelection);
  useEffect(() => {
    resetSelectionRef.current = resetSelection;
  });

  // 1. Load Initial Bus Origin / Destination Cities from DB
  useEffect(() => {
    let isMounted = true;
    async function loadBusLocations() {
      try {
        const [originsResponse, destinationsResponse] = await Promise.all([
          getOriginCities(),
          getDestinationCities(),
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
      resetSelectionRef.current(false);
      setBusSearchError(null);
      return;
    }

    async function searchRegisteredBuses() {
      try {
        setBusSearchLoading(true);
        setBusSearchError(null);
        setMatchingBuses([]);
        resetSelectionRef.current(true);

        const response = await searchBuses(selectedBusOrigin, selectedBusDestination);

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
          resetSelectionRef.current(true);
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
        searchBuses(selectedBusOrigin, selectedBusDestination)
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

  /** Swaps From and To: both the typed text and the chosen cities, so the search reruns the other way. */
  const swapBusCities = () => {
    setBusOriginQuery(busDestinationQuery);
    setBusDestinationQuery(busOriginQuery);
    setSelectedBusOrigin(selectedBusDestination);
    setSelectedBusDestination(selectedBusOrigin);
    setShowBusOriginSuggestions(false);
    setShowBusDestinationSuggestions(false);
  };

  /** Clears the search fields and results (the page clears its own selection). */
  const clearBusSearch = () => {
    setBusOriginQuery("");
    setBusDestinationQuery("");
    setSelectedBusOrigin("");
    setSelectedBusDestination("");
    setMatchingBuses([]);
    setBusSearchError(null);
    setShowBusOriginSuggestions(false);
    setShowBusDestinationSuggestions(false);
  };

  return {
    busOriginQuery,
    setBusOriginQuery,
    busDestinationQuery,
    setBusDestinationQuery,
    selectedBusOrigin,
    setSelectedBusOrigin,
    selectedBusDestination,
    setSelectedBusDestination,
    filteredBusOrigins,
    filteredBusDestinations,
    showBusOriginSuggestions,
    setShowBusOriginSuggestions,
    showBusDestinationSuggestions,
    setShowBusDestinationSuggestions,
    handleSelectBusOrigin,
    handleSelectBusDestination,
    clearBusSearch,
    swapBusCities,
    busSearchLoading,
    busSearchError,
    displayBuses,
  };
}
