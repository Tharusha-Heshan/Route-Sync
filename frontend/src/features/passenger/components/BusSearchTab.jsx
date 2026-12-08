import React from "react";
import { Circle, MapPin, X, ArrowRight, ArrowUpDown, BusFront, ChevronRight } from "lucide-react";
import PassengerLocationField from "./PassengerLocationField";
import { busRisk } from "@/features/passenger/lib/journeyTiming";
import DemoBusTag from "@/components/bus/DemoBusTag";
import { isDemoBus } from "@/lib/demoBus";

function getTripEnds(bus) {
  const isLive = Boolean(bus.isLive);
  const activeDirection = isLive
    ? bus.travelDirection || "FORWARD"
    : bus.nextTripDirection || bus.travelDirection || "FORWARD";
  const isReverse = activeDirection === "REVERSE";

  const origin = bus.originCity || bus.originLocation?.cityName || "Origin";
  const destination = bus.destinationCity || bus.destinationLocation?.cityName || "Destination";

  return isReverse
    ? { from: destination, to: origin, isReverse }
    : { from: origin, to: destination, isReverse };
}

function ArrivalStatus({ bus }) {
  const isLive = Boolean(bus.isLive);
  const isScheduled = !isLive && Boolean(bus.nextDepartureTime);
  const p = bus.progress;

  switch (p?.status) {
    case "approaching":
      return (
        <span className="bus-row-eta">
          <span className="ui-num">{p.etaMinutes}</span>
          <small>min</small>
        </span>
      );
    case "soon":
      return (
        <span className="ui-tag ui-tag--accent">
          <span className="ui-num">{p.etaMinutes} min</span>
        </span>
      );
    case "arriving":
      return <span className="ui-tag ui-tag--accent">Arriving</span>;
    case "passed":
      return <span className="ui-status ui-muted">Passed your stop</span>;
    case "not-on-route":
      return <span className="ui-status ui-muted">Doesn't pass you</span>;
    case "no-stop-here":
      return <span className="ui-status ui-muted">Doesn't stop near you</span>;
    case "off-route":
      return <span className="ui-status ui-muted">Location unclear</span>;
    default:
      break;
  }

  if (isLive) {
    return (
      <span className="ui-status">
        <span className="ui-dot ui-dot--live" />
        Live
      </span>
    );
  }
  if (isScheduled) {
    return (
      <span className="ui-status">
        <span className="ui-num">{bus.nextDepartureTime}</span>
      </span>
    );
  }
  return (
    <span className="ui-status ui-muted">
      <span className="ui-dot ui-dot--off" />
      Offline
    </span>
  );
}

function CityField({
  id,
  label,
  icon: Icon,
  placeholder,
  query,
  setQuery,
  selected,
  setSelected,
  options,
  showSuggestions,
  setShowSuggestions,
  onPick,
  onOpen,
  emptyText,
}) {
  return (
    <div className="ui-field">
      <label className="ui-label" htmlFor={id}>
        {label}
      </label>
      <div className="ui-input-group user-city-dropdown-wrapper">
        {React.createElement(Icon, { size: 16 })}
        <input
          id={id}
          type="text"
          value={query}
          onChange={(e) => {
            const val = e.target.value;
            setQuery(val);
            setSelected("");
            setShowSuggestions(true);
          }}
          onFocus={() => {
            onOpen?.();
            setShowSuggestions(true);
          }}
          onClick={() => setShowSuggestions(true)}
          onKeyDown={(e) => {
            if (e.key === "Escape" || e.key === "Enter") setShowSuggestions(false);
          }}
          placeholder={placeholder}
          className="ui-input"
          autoComplete="off"
          role="combobox"
          aria-expanded={showSuggestions}
        />
        {query && (
          <button
            type="button"
            onClick={() => {
              setQuery("");
              setSelected("");
              setShowSuggestions(false);
            }}
            className="ui-icon-btn ui-input-trailing"
            aria-label={`Clear ${label.toLowerCase()}`}
          >
            <X size={16} />
          </button>
        )}

        {showSuggestions && (options.length > 0 || query.trim().length > 0 || emptyText) && (
          <div className="ui-menu" role="listbox">
            {options.length > 0 ? (
              options.map((location, index) => (
                <button
                  type="button"
                  role="option"
                  key={`${location}-${index}`}
                  className={`ui-menu-item ${selected === location ? "is-active" : ""}`}
                  onClick={() => onPick(location)}
                >
                  <MapPin size={16} />
                  <span>{location}</span>
                </button>
              ))
            ) : (
              <div className="ui-menu-empty">
                {query.trim() && query !== selected ? `No served city matches “${query}”` : emptyText}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export default function BusSearchTab({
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
  handleClearBusSearch,
  swapBusCities,
  busSearchLoading,
  busSearchError,
  displayBuses,
  selectedBus,
  handleSelectBus,
  passengerLocation,
  passengerLocationLoading,
  passengerLocationError,
  handleUsePassengerCurrentLocation,
  handleClearPassengerLocation,
  setPassengerLocation,
  setPassengerLocationError,
  pinPickerMode,
  setPinPickerMode,
}) {
  // Buses that have already passed the passenger's stop are of no use to them, so they are not listed.
  const visibleBuses = displayBuses.filter((bus) => bus.progress?.status !== "passed");
  const passedCount = displayBuses.length - visibleBuses.length;

  const isSearchActive =
    Boolean(selectedBusOrigin) ||
    Boolean(busOriginQuery) ||
    Boolean(selectedBusDestination) ||
    Boolean(busDestinationQuery);

  return (
    <div className="planner-view">
      <div className="planner-fields">
        <CityField
          id="bus-from"
          label="From"
          icon={Circle}
          placeholder="Starting city, e.g. Colombo"
          query={busOriginQuery}
          setQuery={setBusOriginQuery}
          selected={selectedBusOrigin}
          setSelected={setSelectedBusOrigin}
          options={filteredBusOrigins}
          showSuggestions={showBusOriginSuggestions}
          setShowSuggestions={setShowBusOriginSuggestions}
          onPick={handleSelectBusOrigin}
          onOpen={() => {
            refreshTripEnds();
            setShowBusDestinationSuggestions(false);
          }}
          emptyText={
            selectedBusDestination
              ? `No bus trip ends at ${selectedBusDestination} right now`
              : "No buses are running right now"
          }
        />
        <button
          type="button"
          onClick={swapBusCities}
          disabled={!busOriginQuery && !busDestinationQuery}
          className="ui-icon-btn journey-swap"
          aria-label="Swap from and to"
          title="Swap from and to"
        >
          <ArrowUpDown size={16} />
        </button>
        <CityField
          id="bus-to"
          label="To"
          icon={MapPin}
          placeholder="Destination city, e.g. Kandy"
          query={busDestinationQuery}
          setQuery={setBusDestinationQuery}
          selected={selectedBusDestination}
          setSelected={setSelectedBusDestination}
          options={filteredBusDestinations}
          showSuggestions={showBusDestinationSuggestions}
          setShowSuggestions={setShowBusDestinationSuggestions}
          onPick={handleSelectBusDestination}
          onOpen={() => {
            refreshTripEnds();
            setShowBusOriginSuggestions(false);
          }}
          emptyText={
            selectedBusOrigin
              ? `No bus trip starts at ${selectedBusOrigin} right now`
              : "No buses are running right now"
          }
        />
        <PassengerLocationField
          passengerLocation={passengerLocation}
          passengerLocationLoading={passengerLocationLoading}
          passengerLocationError={passengerLocationError}
          handleUsePassengerCurrentLocation={handleUsePassengerCurrentLocation}
          handleClearPassengerLocation={handleClearPassengerLocation}
          setPassengerLocation={setPassengerLocation}
          setPassengerLocationError={setPassengerLocationError}
          pinPickerMode={pinPickerMode}
          setPinPickerMode={setPinPickerMode}
        />
      </div>

      {!isSearchActive && (
        <div className="ui-empty">
          <BusFront size={24} />
          <strong>Find buses on a route</strong>
          <span>Pick where you start and where you are going to see every registered bus between them</span>
        </div>
      )}

      {busSearchLoading && (
        <div className="ui-loading">
          <span className="ui-spinner" />
          Searching buses
        </div>
      )}

      {busSearchError && (
        <div className="ui-notice ui-notice--error">{busSearchError}</div>
      )}

      {isSearchActive && !busSearchLoading && (
        <section className="planner-results" aria-label="Matching buses">
          <header className="planner-results-header">
            <span className="ui-section-title">
              {visibleBuses.length === 1 ? "1 bus" : `${visibleBuses.length} buses`}
            </span>
            <button type="button" onClick={handleClearBusSearch} className="ui-btn ui-btn--ghost ui-btn--sm">
              Clear
            </button>
          </header>

          {visibleBuses.length > 0 && !passengerLocation && (
            <p className="ui-hint">Set your stop to see when each bus reaches you</p>
          )}

          {visibleBuses.length > 0 ? (
            <ul className="bus-list">
              {visibleBuses.map((bus) => {
                const isLive = Boolean(bus.isLive);
                const isScheduled = !isLive && Boolean(bus.nextDepartureTime);
                const { from, to, isReverse } = getTripEnds(bus);
                const risk = busRisk(bus, Boolean(passengerLocation));

                return (
                  <li key={bus.id}>
                    <button
                      type="button"
                      className={`bus-row ${selectedBus?.id === bus.id ? "is-selected" : ""} ${risk ? `risk-${risk.level}` : ""}`}
                      title={risk?.message}
                      onClick={() => handleSelectBus(bus)}
                    >
                      <span className={`ui-plate ${isLive ? "ui-plate--live" : ""}`}>
                        {bus.routeNumber || "—"}
                      </span>

                      <span className="bus-row-body">
                        <span className="bus-row-route">
                          <span>{from}</span>
                          <ArrowRight size={14} />
                          <span>{to}</span>
                        </span>
                        <span className="bus-row-meta">
                          <span className="ui-mono">{bus.plateNumber || bus.id}</span>
                          {isDemoBus(bus) && <DemoBusTag />}
                          {isScheduled && <span>{isReverse ? "Return trip" : "Outbound trip"}</span>}
                        </span>
                      </span>

                      <span className="bus-row-status">
                        <ArrivalStatus bus={bus} />
                        <ChevronRight size={16} className="bus-row-chevron" />
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : passedCount > 0 ? (
            <div className="ui-empty">
              <strong>Every bus on this route has passed your stop</strong>
              <span>They stay on the map in grey. The next bus shows up here once it is on its way</span>
            </div>
          ) : (
            <div className="ui-empty">
              <strong>No buses on this route yet</strong>
              <span>Try a nearby city, or plan a journey with a transfer instead</span>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
