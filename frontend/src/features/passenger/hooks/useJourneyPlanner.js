import { useEffect, useMemo, useRef, useState } from "react";
import { planJourney } from "@/api/journey";
import { useTrafficEta } from "@/features/passenger/hooks/useTrafficEta";
import { computeJourneyTiming, getLegBoardProgress, pickBestVariant, rankJourneyPlans } from "@/features/passenger/lib/journeyTiming";
import { buildJourneyMapRoute } from "@/features/passenger/lib/journeyMapRoute";
import { reverseGeocode } from "@/lib/reverseGeocode";

/**
 * Plan a journey: start/end points, the planner request, choosing the earliest reachable bus
 * combination per option, ranking, a clock for the timeline, and a traffic ETA for the first bus
 * of the selected option.
 *
 * @param activeTab        "bus" | "journey"; plans are only fetched on the journey tab
 * @param busesById        live buses by id
 * @param setSelectedRoute the page's route setter (the map shows that route)
 * @param setPinPickerMode the page's pin-mode setter (shared with Find a bus)
 * @param requestMapFit    () => void, fits the map to the route after a user choice
 */
export function useJourneyPlanner({ activeTab, busesById, setSelectedRoute, setPinPickerMode, requestMapFit }) {
  const [pickupLocation, setPickupLocation] = useState(null);
  const [dropoffLocation, setDropoffLocation] = useState(null);
  const [journeyPlans, setJourneyPlans] = useState([]);
  const [journeyLoading, setJourneyLoading] = useState(false);
  const [journeyError, setJourneyError] = useState(null);
  const [selectedJourneyPlan, setSelectedJourneyPlan] = useState(null);
  const [sortBy, setSortBy] = useState("RECOMMENDED");
  const [nowMs, setNowMs] = useState(() => Date.now()); // clock for journey timings
  const busesByIdRef = useRef(new Map()); // latest live buses, for choosing the best option when results arrive
  const chosenJourneyPlansRef = useRef([]); // latest ranked options, for re-selecting on tab change
  const [selectedDirectRoute, setSelectedDirectRoute] = useState(null); // Backward compatibility for dev metrics

  // Multi-transit journey plan selection & map setup
  const handleSelectJourneyPlan = (plan) => {
    setSelectedJourneyPlan(plan);
    if (!plan) {
      setSelectedRoute(null);
      setSelectedDirectRoute(null);
      return;
    }

    try {
      const { route, directRoute } = buildJourneyMapRoute(plan, busesByIdRef.current);
      setSelectedDirectRoute(directRoute);
      setSelectedRoute(route);
    } catch (err) {
      console.error("Failed to assemble journey route on map:", err);
    }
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
    const loc = await reverseGeocode(lat, lng);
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
    const loc = await reverseGeocode(lat, lng);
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
        const loc = await reverseGeocode(lat, lng);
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

  /** Leaving the journey tab: drop the selection (the page clears the drawn route). */
  const leaveJourneyTab = () => {
    setSelectedJourneyPlan(null);
    setSelectedDirectRoute(null);
  };

  /** Back on the journey tab: show the selected option again, or the best one. */
  const enterJourneyTab = () => {
    const ranked = chosenJourneyPlansRef.current;
    const current = selectedJourneyPlan && ranked.find((p) => p.id === selectedJourneyPlan.id);
    if (current) {
      handleSelectJourneyPlan(current);
    } else if (ranked.length > 0) {
      handleSelectJourneyPlan(ranked[0]);
    } else {
      setSelectedRoute(null);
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

        const response = await planJourney({
          originLat: pLat,
          originLng: pLng,
          destLat: dLat,
          destLng: dLng,
          sortBy,
        });
        if (!isMounted) return;

        if (!response.ok) {
          throw new Error(`Journey service returned ${response.status}`);
        }

        const options = await response.json();
        if (!isMounted) return;

        const results = Array.isArray(options) ? options : [];
        setNowMs(Date.now());
        setJourneyPlans(results);
        setJourneyLoading(false);

        if (results.length > 0) {
          // Select the option that ranks first on live reachability, as the list will show it.
          const now = Date.now();
          const ranked = rankJourneyPlans(
            results
              .map((plan) => pickBestVariant(plan, busesByIdRef.current, now))
              .filter((plan) => !plan.busesGone),
            sortBy
          );
          handleSelectJourneyPlan(ranked[0] || null);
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

  // 12. Journey options: for each one, pick the earliest bus combination the passenger can still
  // catch in sequence, then rank reachable options first. Refreshed on every live tick.
  useEffect(() => {
    busesByIdRef.current = busesById;
  }, [busesById]);

  // Clock for the timeline; live bus ticks refresh the ETAs, this keeps clock times and schedules current.
  const hasJourneyPlans = activeTab === "journey" && journeyPlans.length > 0;
  useEffect(() => {
    if (!hasJourneyPlans) return;
    const tick = () => setNowMs(Date.now());
    const first = setTimeout(tick, 0); // catch up straight away when plans become visible
    const id = setInterval(tick, 10000);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, [hasJourneyPlans]);

  // Variant choice and ranking use the distance-based estimates only, so traffic can't feed back into them.
  // Options whose buses have all passed (or will pass before the passenger gets there) are dropped.
  const { chosenJourneyPlans, goneJourneyPlanCount } = useMemo(() => {
    const picked = journeyPlans.map((plan) => pickBestVariant(plan, busesById, nowMs));
    const visible = picked.filter((plan) => !plan.busesGone);
    return {
      chosenJourneyPlans: rankJourneyPlans(visible, sortBy),
      goneJourneyPlanCount: picked.length - visible.length,
    };
  }, [journeyPlans, busesById, nowMs, sortBy]);
  useEffect(() => {
    chosenJourneyPlansRef.current = chosenJourneyPlans;
  }, [chosenJourneyPlans]);

  const selectedChosenPlan = useMemo(
    () => (selectedJourneyPlan ? chosenJourneyPlans.find((p) => p.id === selectedJourneyPlan.id) || null : null),
    [chosenJourneyPlans, selectedJourneyPlan]
  );

  // When the selected option switches to another bus (e.g. its bus passed and the next one takes over),
  // redraw the map for the new bus legs.
  // If the selected option disappears (its buses have gone), move to the best remaining one.
  const selectedChosenVariantKey = selectedChosenPlan?.variantKey;
  const selectedPlanGone = Boolean(selectedJourneyPlan) && !selectedChosenPlan;
  useEffect(() => {
    if (activeTab !== "journey" || !selectedJourneyPlan) return;
    if (!selectedChosenPlan) {
      if (journeyPlans.length > 0) handleSelectJourneyPlan(chosenJourneyPlans[0] || null);
      return;
    }
    if (selectedChosenVariantKey === selectedJourneyPlan.variantKey) return;
    handleSelectJourneyPlan(selectedChosenPlan);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, selectedChosenVariantKey, selectedPlanGone]);

  const handleUserSelectJourneyPlan = (plan) => {
    requestMapFit();
    handleSelectJourneyPlan(plan);
  };

  // Traffic-aware arrival only for the first bus of the selected option (keeps Google usage low).
  const journeyTrafficTarget = useMemo(() => {
    if (activeTab !== "journey" || !selectedChosenPlan) return null;
    const leg = (selectedChosenPlan.legs || []).find((l) => l.legType !== "WALK");
    if (!leg) return null;
    const bus = busesById.get(leg.busId);
    const progress = getLegBoardProgress(leg, bus);
    if (!progress || (progress.status !== "approaching" && progress.status !== "soon")) return null;
    return {
      key: `journey|${selectedChosenPlan.id}|${leg.busId}|${leg.fromLat},${leg.fromLng}`,
      planId: selectedChosenPlan.id,
      bus,
      progress,
    };
  }, [activeTab, selectedChosenPlan, busesById]);

  const journeyTrafficEta = useTrafficEta({
    key: journeyTrafficTarget?.key || "",
    liveBus: journeyTrafficTarget?.bus,
    stopPoint: journeyTrafficTarget?.progress.stopPoint,
    remainingMeters: journeyTrafficTarget?.progress.remainingMeters,
    enabled: Boolean(journeyTrafficTarget),
  });

  const timedJourneyPlans = useMemo(() => {
    if (!journeyTrafficEta || !journeyTrafficTarget) return chosenJourneyPlans;
    return chosenJourneyPlans.map((plan) =>
      plan.id === journeyTrafficTarget.planId
        ? { ...plan, timing: computeJourneyTiming(plan, busesById, nowMs, { trafficEta: journeyTrafficEta }) }
        : plan
    );
  }, [chosenJourneyPlans, journeyTrafficEta, journeyTrafficTarget, busesById, nowMs]);

  return {
    pickupLocation,
    setPickupLocation,
    dropoffLocation,
    setDropoffLocation,
    handlePickupPinned,
    handleDropoffPinned,
    handleUseCurrentLocation,
    handleSwap,
    handleClearJourney,
    journeyLoading,
    journeyError,
    sortBy,
    setSortBy,
    selectedJourneyPlan,
    selectedChosenPlan,
    selectedDirectRoute,
    timedJourneyPlans,
    goneJourneyPlanCount,
    handleUserSelectJourneyPlan,
    leaveJourneyTab,
    enterJourneyTab,
  };
}
