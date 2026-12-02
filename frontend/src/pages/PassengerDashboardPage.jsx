import React, { useEffect, useMemo, useRef, useState } from "react";
import { BusFront, Route, ChevronLeft, ChevronRight } from "lucide-react";
import AppTopbar from "@/components/layout/AppTopbar";
import BusMap from "@/components/map/BusMap";
import { useWebSocket } from "@/hooks/useWebSocket";
import useSheetDrag from "@/hooks/useSheetDrag";
import { computeH3CellsForPath, computeMultiLevelH3Layers } from "@/lib/h3Transit";
import { reverseGeocode } from "@/lib/reverseGeocode";
import { compareByProgress } from "@/features/passenger/lib/busProgress";
import { useBusSearch } from "@/features/passenger/hooks/useBusSearch";
import { usePassengerLocation, usePassengerRouteProximity } from "@/features/passenger/hooks/usePassengerLocation";
import { useSelectedBusRoute } from "@/features/passenger/hooks/useSelectedBusRoute";
import { useOpenedBusProgress } from "@/features/passenger/hooks/useOpenedBusProgress";
import { useJourneyPlanner } from "@/features/passenger/hooks/useJourneyPlanner";
import BusSearchTab from "@/features/passenger/components/BusSearchTab";
import LiveTrackingCard from "@/features/passenger/components/LiveTrackingCard";
import JourneyPlannerTab from "@/features/passenger/components/JourneyPlannerTab";
import DevToolsDock from "@/features/passenger/components/DevToolsDock";
import RoadSnappingInspector from "@/features/passenger/components/RoadSnappingInspector";
import "./PassengerDashboardPage.css";

/**
 * Passenger map. Owns what both tabs share (the drawn route, the opened bus, pin mode, map
 * fitting, the panel) and delegates each tab's state to its hook.
 */
export default function PassengerDashboardPage() {
  const { buses, status } = useWebSocket();

  // Panel & Tab State
  const [isRoutePanelOpen, setIsRoutePanelOpen] = useState(true);
  const panelRef = useRef(null);
  const sheetDragHandlers = useSheetDrag({
    sheetRef: panelRef,
    open: isRoutePanelOpen,
    setOpen: setIsRoutePanelOpen,
    peekPx: 64,
    enabled: () => window.matchMedia("(max-width: 768px)").matches,
  });
  const [activeTab, setActiveTab] = useState("bus");

  // Shared between the tabs: the route drawn on the map, the opened bus, pin mode, map fitting
  const [selectedRoute, setSelectedRoute] = useState(null);
  const [selectedBus, setSelectedBus] = useState(null);
  const [pinPickerMode, setPinPickerMode] = useState(null); // 'pickup' | 'dropoff' | 'stop' | null
  // Bumped only when the passenger picks a bus or an option, so the map fits the route then and
  // never on its own (setting points, auto-selection and live bus switches leave the view alone).
  const [mapFitKey, setMapFitKey] = useState(0);
  const requestMapFit = () => setMapFitKey((k) => k + 1);

  // Developer overlays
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

  // Find a bus
  const {
    passengerLocation,
    setPassengerLocation,
    passengerLocationLoading,
    passengerLocationError,
    setPassengerLocationError,
    handleUsePassengerCurrentLocation,
    handleClearPassengerLocation,
  } = usePassengerLocation();

  const busSearch = useBusSearch({
    buses,
    passengerLocation,
    resetSelection: (includeRoute) => {
      setSelectedBus(null);
      if (includeRoute) setSelectedRoute(null);
    },
  });
  const { displayBuses } = busSearch;

  useSelectedBusRoute(selectedBus, setSelectedRoute);
  const { liveSelectedBus, openedBusProgress } = useOpenedBusProgress({ selectedBus, buses, passengerLocation });
  const proximity = usePassengerRouteProximity(passengerLocation, selectedRoute);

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

  // Plan a journey
  const busesById = useMemo(() => new Map(buses.map((b) => [b.id, b])), [buses]);
  const journey = useJourneyPlanner({ activeTab, busesById, setSelectedRoute, setPinPickerMode, requestMapFit });
  const { selectedJourneyPlan, selectedChosenPlan, selectedDirectRoute } = journey;

  const handleSelectBus = (bus) => {
    requestMapFit();
    setSelectedBus(bus);
    setSelectedRoute(null);
  };

  const handleClearBusSearch = () => {
    busSearch.clearBusSearch();
    setSelectedBus(null);
    setPassengerLocation(null);
    setPassengerLocationError(null);
    setSelectedRoute(null);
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

    const loc = await reverseGeocode(lat, lng);
    setPassengerLocation(loc);
  };

  const handleTabChange = (tab) => {
    setActiveTab(tab);
    setPinPickerMode(null);
    if (tab === "bus") {
      journey.leaveJourneyTab();
      setSelectedRoute(null);
    } else if (tab === "journey") {
      setSelectedBus(null);
      journey.enterJourneyTab();
    }
  };

  // Memoized so the map doesn't redraw the whole route on every re-render (e.g. each live bus tick).
  const debugRouteConnection = proximity.debugConnection;
  const debugSelectedRoute = useMemo(
    () =>
      selectedRoute && debugRouteConnection
        ? { ...selectedRoute, debugConnection: debugRouteConnection }
        : selectedRoute,
    [selectedRoute, debugRouteConnection]
  );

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
      <AppTopbar connection={status} />

      <div className="passenger-body">
        <aside
          ref={panelRef}
          id="trip-planner-panel"
          className={`passenger-panel ${isRoutePanelOpen ? "" : "is-collapsed"}`}
          aria-label="Trip planner"
        >
          {/* Desktop: a tab on the panel's edge folds it away and brings it back */}
          <button
            type="button"
            className="passenger-panel-edge"
            onClick={() => setIsRoutePanelOpen((prev) => !prev)}
            aria-controls="trip-planner-panel"
            aria-expanded={isRoutePanelOpen}
            aria-label={isRoutePanelOpen ? "Hide planner" : "Show planner"}
            title={isRoutePanelOpen ? "Hide planner" : "Show planner"}
          >
            {isRoutePanelOpen ? <ChevronLeft size={16} /> : <ChevronRight size={16} />}
          </button>

          {/* Phones: the head is the drawer handle; drag it down to close, up to open */}
          <div className="passenger-panel-head" {...sheetDragHandlers}>
            <button
              type="button"
              className="passenger-panel-grabber"
              onClick={() => setIsRoutePanelOpen((prev) => !prev)}
              aria-controls="trip-planner-panel"
              aria-expanded={isRoutePanelOpen}
              aria-label={isRoutePanelOpen ? "Close planner" : "Open planner"}
            >
              <span aria-hidden="true" />
            </button>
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
                  passengerRouteWarning={proximity.warning}
                  passengerRouteDistance={proximity.distance}
                  progress={openedBusProgress}
                  handleUsePassengerCurrentLocation={handleUsePassengerCurrentLocation}
                  handleClearPassengerLocation={handleClearPassengerLocation}
                  setPassengerLocation={setPassengerLocation}
                  setPassengerLocationError={setPassengerLocationError}
                  onBack={handleBackToBuses}
                />
              ) : (
                <BusSearchTab
                  busOriginQuery={busSearch.busOriginQuery}
                  setBusOriginQuery={busSearch.setBusOriginQuery}
                  busDestinationQuery={busSearch.busDestinationQuery}
                  setBusDestinationQuery={busSearch.setBusDestinationQuery}
                  selectedBusOrigin={busSearch.selectedBusOrigin}
                  setSelectedBusOrigin={busSearch.setSelectedBusOrigin}
                  selectedBusDestination={busSearch.selectedBusDestination}
                  setSelectedBusDestination={busSearch.setSelectedBusDestination}
                  filteredBusOrigins={busSearch.filteredBusOrigins}
                  filteredBusDestinations={busSearch.filteredBusDestinations}
                  showBusOriginSuggestions={busSearch.showBusOriginSuggestions}
                  setShowBusOriginSuggestions={busSearch.setShowBusOriginSuggestions}
                  showBusDestinationSuggestions={busSearch.showBusDestinationSuggestions}
                  setShowBusDestinationSuggestions={busSearch.setShowBusDestinationSuggestions}
                  handleSelectBusOrigin={busSearch.handleSelectBusOrigin}
                  handleSelectBusDestination={busSearch.handleSelectBusDestination}
                  handleClearBusSearch={handleClearBusSearch}
                  swapBusCities={busSearch.swapBusCities}
                  busSearchLoading={busSearch.busSearchLoading}
                  busSearchError={busSearch.busSearchError}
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
                pickupLocation={journey.pickupLocation}
                setPickupLocation={journey.setPickupLocation}
                dropoffLocation={journey.dropoffLocation}
                setDropoffLocation={journey.setDropoffLocation}
                handleUseCurrentLocation={journey.handleUseCurrentLocation}
                handleSwap={journey.handleSwap}
                handleClearJourney={journey.handleClearJourney}
                pinPickerMode={pinPickerMode}
                setPinPickerMode={setPinPickerMode}
                journeyPlans={journey.timedJourneyPlans}
                journeyLoading={journey.journeyLoading}
                journeyError={journey.journeyError}
                selectedJourneyPlan={selectedJourneyPlan}
                handleSelectJourneyPlan={journey.handleUserSelectJourneyPlan}
                goneOptionCount={journey.goneJourneyPlanCount}
                sortBy={journey.sortBy}
                setSortBy={journey.setSortBy}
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
                    (selectedChosenPlan || selectedJourneyPlan).legs?.some((l) => l.busId === b.id)
                  )
                : listBuses.filter((b) => b.hasLiveLocation && b.progress?.status !== "passed")
            }
            selectedRoute={debugSelectedRoute}
            h3Layers={h3Layers}
            showH3Hexagons={showH3Hexagons}
            pickupLocation={activeTab === "bus" ? passengerLocation : journey.pickupLocation}
            dropoffLocation={activeTab === "bus" ? null : journey.dropoffLocation}
            pinPickerMode={pinPickerMode}
            onPickupPinned={activeTab === "bus" ? handleStopPinned : journey.handlePickupPinned}
            onDropoffPinned={journey.handleDropoffPinned}
            directJourney={selectedDirectRoute}
            devMode={devMode}
            fitRequestKey={mapFitKey}
          />

          {showDevControls && (
            <DevToolsDock
              selectedRoute={selectedRoute}
              h3Layers={h3Layers}
              showH3Hexagons={showH3Hexagons}
              setShowH3Hexagons={setShowH3Hexagons}
              devMode={devMode}
              setDevMode={setDevMode}
            />
          )}

          {devMode && selectedDirectRoute && <RoadSnappingInspector route={selectedDirectRoute} />}
        </main>
      </div>
    </div>
  );
}
