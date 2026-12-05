import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getTripEnds, searchBuses } from "@/api/buses";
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
  // [start city, end city] of each searchable bus's trip (from /api/buses/trip-ends)
  const [tripEnds, setTripEnds] = useState([]);
  const [showBusOriginSuggestions, setShowBusOriginSuggestions] = useState(false);
  const [showBusDestinationSuggestions, setShowBusDestinationSuggestions] = useState(false);
  const [matchingBuses, setMatchingBuses] = useState([]);
  const [busSearchLoading, setBusSearchLoading] = useState(false);
  const [busSearchError, setBusSearchError] = useState(null);

  const resetSelectionRef = useRef(resetSelection);
  useEffect(() => {
    resetSelectionRef.current = resetSelection;
  });

  // 1. Load where each bus's trip starts and ends. Buses turn around and go live or offline, so this is
  // reloaded whenever a city field gets focus (refreshTripEnds).
  const refreshTripEnds = useCallback(() => {
    loadTripEnds().then((routes) => routes && setTripEnds(routes));
  }, []);

  useEffect(() => {
    let isMounted = true;
    loadTripEnds().then((routes) => {
      if (isMounted && routes) setTripEnds(routes);
    });
    return () => {
      isMounted = false;
    };
  }, []);

  // 2. Suggestions: From lists where bus trips start, To where they end (never stops in between). With
  // the other field chosen, only cities that make a real bus's start and end with it.
  const originCandidates = useMemo(
    () => tripCities(tripEnds, "from", selectedBusDestination),
    [tripEnds, selectedBusDestination]
  );
  const destinationCandidates = useMemo(
    () => tripCities(tripEnds, "to", selectedBusOrigin),
    [tripEnds, selectedBusOrigin]
  );

  const filteredBusOrigins = useMemo(
    () => filterCities(originCandidates, busOriginQuery, selectedBusOrigin),
    [originCandidates, busOriginQuery, selectedBusOrigin]
  );
  const filteredBusDestinations = useMemo(
    () => filterCities(destinationCandidates, busDestinationQuery, selectedBusDestination),
    [destinationCandidates, busDestinationQuery, selectedBusDestination]
  );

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
  // Picking a city clears the other field when no bus's trip runs between the two.
  const handleSelectBusOrigin = (location) => {
    setSelectedBusOrigin(location);
    setBusOriginQuery(location);
    setShowBusOriginSuggestions(false);
    if (selectedBusDestination && !tripCities(tripEnds, "to", location).includes(selectedBusDestination)) {
      setSelectedBusDestination("");
      setBusDestinationQuery("");
    }
  };

  const handleSelectBusDestination = (location) => {
    setSelectedBusDestination(location);
    setBusDestinationQuery(location);
    setShowBusDestinationSuggestions(false);
    if (selectedBusOrigin && !tripCities(tripEnds, "from", location).includes(selectedBusOrigin)) {
      setSelectedBusOrigin("");
      setBusOriginQuery("");
    }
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
    refreshTripEnds,
    clearBusSearch,
    swapBusCities,
    busSearchLoading,
    busSearchError,
    displayBuses,
  };
}

/** [start, end] city pairs of the searchable buses' trips, or null when they could not be loaded. */
async function loadTripEnds() {
  try {
    const response = await getTripEnds();
    if (!response.ok) return null;
    const data = await response.json();
    return Array.isArray(data) ? data.filter((r) => Array.isArray(r) && r.length === 2) : [];
  } catch (error) {
    console.error("Failed to load bus trips:", error);
    return null;
  }
}

/**
 * Cities for one picker, sorted. side "from": where a bus trip starts; side "to": where one ends. When the
 * other picker has a city (`other`), only trips between the two count, so every pair is one bus's own
 * start and end.
 */
export function tripCities(tripEnds, side, other) {
  const key = (c) => c.trim().toLowerCase();
  const otherKey = other ? key(other) : null;
  const result = new Map(); // lower case -> display name
  for (const [start, end] of tripEnds) {
    const mine = side === "from" ? start : end;
    const theirs = side === "from" ? end : start;
    if (otherKey && key(theirs) !== otherKey) continue;
    result.set(key(mine), mine);
  }
  return [...result.values()].sort((a, b) => a.localeCompare(b));
}

/** Candidates matching the typed text; all of them while the field is empty or shows the chosen city. */
function filterCities(candidates, query, selected) {
  const q = query.trim().toLowerCase();
  if (!q || (selected && query === selected)) return candidates;
  return candidates.filter((c) => c.toLowerCase().includes(q));
}
