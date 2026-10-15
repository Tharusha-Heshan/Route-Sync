import React from "react";
import { Bus, MapPin, Navigation, X } from "lucide-react";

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
  handleClearBusSearch,
  busSearchLoading,
  displayBuses,
  selectedBus,
  handleSelectBus,
}) {
  const isSearchActive =
    Boolean(selectedBusOrigin) ||
    Boolean(busOriginQuery) ||
    Boolean(selectedBusDestination) ||
    Boolean(busDestinationQuery);

  return (
    <>
      <div className="user-route-section-title">Find a registered bus</div>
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
                  setShowBusOriginSuggestions(false);
                }}
                className="user-input-clear-btn"
              >
                <X size={13} />
              </button>
            )}
          </div>

          {showBusOriginSuggestions && busOriginQuery.trim().length > 0 && (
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
                  setShowBusDestinationSuggestions(false);
                }}
                className="user-input-clear-btn"
              >
                <X size={13} />
              </button>
            )}
          </div>

          {showBusDestinationSuggestions && busDestinationQuery.trim().length > 0 && (
            <div className="user-dropdown-menu">
              {filteredBusDestinations.length > 0 ? (
                filteredBusDestinations.map((location, index) => (
                  <button
                    type="button"
                    key={`${location}-${index}`}
                    className={`user-dropdown-item ${
                      selectedBusDestination === location ? "active" : ""
                    }`}
                    onClick={() => handleSelectBusDestination(location)}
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
        <div className="user-route-loading">Searching registered buses...</div>
      )}

      {/* MATCHING BUSES LIST (ONLY SHOWN WHEN SEARCHED) */}
      {isSearchActive && (
        <div className="user-matching-buses">
          <div className="user-route-section-title">
            Matching buses ({displayBuses.length})
          </div>
          <div className="user-route-section-subtitle">
            Select a bus to track its real-time GPS location and route.
          </div>

          {displayBuses.length > 0 ? (
            displayBuses.map((bus) => {
                  const isLive = Boolean(bus.isLive);
                  const isScheduled = !isLive && Boolean(bus.nextDepartureTime);
                  const activeDirection = isLive
                    ? (bus.travelDirection || "FORWARD")
                    : (bus.nextTripDirection || bus.travelDirection || "FORWARD");
                  const isReverse = activeDirection === "REVERSE";

                  const originName = isReverse
                    ? (bus.destinationCity || bus.destinationLocation?.cityName || "Destination")
                    : (bus.originCity || bus.originLocation?.cityName || "Origin");

                  const destName = isReverse
                    ? (bus.originCity || bus.originLocation?.cityName || "Origin")
                    : (bus.destinationCity || bus.destinationLocation?.cityName || "Destination");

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
                            isLive ? "live" : isScheduled ? "scheduled" : ""
                          }`}
                          style={
                            !isLive && isScheduled
                              ? {
                                  background: "rgba(245, 158, 11, 0.15)",
                                  color: "#fbbf24",
                                  borderColor: "rgba(245, 158, 11, 0.35)",
                                }
                              : undefined
                          }
                        >
                          {isLive
                            ? "● Live GPS"
                            : isScheduled
                            ? `🕒 Departs ${bus.nextDepartureTime}`
                            : "Registered"}
                        </span>
                      </div>

                      <div className="user-matching-bus-route">
                        {originName}
                        {" → "}
                        {destName}
                      </div>

                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          marginTop: "4px",
                        }}
                      >
                        <div className="user-matching-bus-route-number">
                          Route {bus.routeNumber || "—"}
                        </div>

                        {isScheduled && (
                          <span
                            style={{
                              fontSize: "0.68rem",
                              fontWeight: 600,
                              color: isReverse ? "#c084fc" : "#38bdf8",
                              background: isReverse
                                ? "rgba(192, 132, 252, 0.12)"
                                : "rgba(56, 189, 248, 0.12)",
                              border: `1px solid ${
                                isReverse
                                  ? "rgba(192, 132, 252, 0.25)"
                                  : "rgba(56, 189, 248, 0.25)"
                              }`,
                              padding: "1px 6px",
                              borderRadius: "999px",
                            }}
                          >
                            {isReverse ? "Return Trip" : "Outbound Trip"}
                          </span>
                        )}
                      </div>
                    </button>
                  );
            })
          ) : (
            <div className="user-dropdown-empty" style={{ padding: "1rem", textAlign: "center" }}>
              No active buses found matching your search.
            </div>
          )}
        </div>
      )}

      {isSearchActive && (
        <button
          type="button"
          onClick={handleClearBusSearch}
          className="user-clear-filter-btn"
        >
          <X size={12} />
          Clear search
        </button>
      )}
    </>
  );
}
