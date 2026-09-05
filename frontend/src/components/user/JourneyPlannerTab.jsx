import React from "react";
import { LocateFixed, GripVertical, X, ArrowLeftRight, Compass } from "lucide-react";
import NominatimPlacePicker from "../common/NominatimPlacePicker";

export default function JourneyPlannerTab({
  originLocation,
  setOriginLocation,
  destinationLocation,
  setDestinationLocation,
  middleStops,
  newMiddleLocation,
  setNewMiddleLocation,
  handleAddMiddleStop,
  removeMiddleStop,
  handleDragStart,
  handleDragEnter,
  handleDrop,
  handleUseCurrentLocation,
  handleSwap,
  handleClearJourney,
  setSelectedRoute,
  setRouteError,
  routeLoading,
  routeError,
  selectedRoute,
}) {
  return (
    <>
      <div className="user-route-section-title">Plan your own journey</div>
      <div className="user-route-section-subtitle">
        Choose your starting point, add optional middle locations, and select your destination.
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
                  <div style={{ minWidth: 0 }}>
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
          <div className="user-waypoints-empty">No middle locations added.</div>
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
      <button type="button" onClick={handleSwap} className="user-swap-btn">
        <ArrowLeftRight size={15} />
        Swap
      </button>

      {/* ROUTE STATUS */}
      {routeLoading && (
        <div className="user-route-loading">Calculating road route...</div>
      )}

      {routeError && <div className="user-route-error">{routeError}</div>}

      {selectedRoute && (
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
    </>
  );
}
