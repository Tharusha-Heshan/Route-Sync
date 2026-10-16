import React from "react";
import {
  LocateFixed,
  MapPin,
  ArrowLeftRight,
  Bus,
  Footprints,
  Navigation,
  Sparkles,
  X,
  Compass,
} from "lucide-react";
import NominatimPlacePicker from "../common/NominatimPlacePicker";

export default function JourneyPlannerTab({
  pickupLocation,
  setPickupLocation,
  dropoffLocation,
  setDropoffLocation,
  handleUseCurrentLocation,
  handleSwap,
  handleClearJourney,
  pinPickerMode,
  setPinPickerMode,
  directRoutes = [],
  directRoutesLoading = false,
  directRoutesError = null,
  selectedDirectRoute = null,
  handleSelectDirectRoute,
}) {
  return (
    <>
      <div className="user-route-section-title">Smart Journey Matcher</div>
      <div className="user-route-section-subtitle">
        Pick your pickup and drop-off points to find the best direct bus routes.
      </div>

      {/* 1. PICKUP LOCATION */}
      <div className="user-route-location-section">
        <label style={{ display: "flex", alignItems: "center", gap: 6, color: "#10b981", fontWeight: 700 }}>
          <MapPin size={14} color="#10b981" />
          Pickup Location
        </label>
        <NominatimPlacePicker
          value={pickupLocation}
          placeholder="Search pickup point or bus stop..."
          onSelect={(location) => {
            setPickupLocation(location);
            setPinPickerMode(null);
          }}
        />

        <div className="user-location-actions-row">
          <button
            type="button"
            onClick={() =>
              setPinPickerMode((prev) => (prev === "pickup" ? null : "pickup"))
            }
            className={`user-pin-picker-btn ${pinPickerMode === "pickup" ? "active" : ""}`}
            title="Click anywhere on the map to drop a pickup pin"
          >
            <MapPin size={13} />
            {pinPickerMode === "pickup" ? "Click Map..." : "Pin on Map"}
          </button>

          <button
            type="button"
            onClick={handleUseCurrentLocation}
            className="user-current-location-btn"
          >
            <LocateFixed size={13} />
            My Location
          </button>

          {pickupLocation && (
            <button
              type="button"
              onClick={() => setPickupLocation(null)}
              className="user-current-location-btn"
              style={{ color: "#ef4444", borderColor: "rgba(239, 68, 68, 0.3)" }}
              title="Clear pickup location"
            >
              <X size={13} />
              Clear
            </button>
          )}
        </div>
      </div>

      {/* SWAP BUTTON */}
      <button
        type="button"
        onClick={handleSwap}
        className="user-swap-btn"
        title="Swap pickup and drop-off locations"
      >
        <ArrowLeftRight size={14} />
        Swap Locations
      </button>

      {/* 2. DROP-OFF LOCATION */}
      <div className="user-route-location-section">
        <label style={{ display: "flex", alignItems: "center", gap: 6, color: "#ef4444", fontWeight: 700 }}>
          <Navigation size={14} color="#ef4444" />
          Drop-off Location
        </label>
        <NominatimPlacePicker
          value={dropoffLocation}
          placeholder="Search destination or drop-off point..."
          onSelect={(location) => {
            setDropoffLocation(location);
            setPinPickerMode(null);
          }}
        />

        <div className="user-location-actions-row">
          <button
            type="button"
            onClick={() =>
              setPinPickerMode((prev) => (prev === "dropoff" ? null : "dropoff"))
            }
            className={`user-pin-picker-btn ${pinPickerMode === "dropoff" ? "active" : ""}`}
            title="Click anywhere on the map to drop a drop-off pin"
          >
            <MapPin size={13} />
            {pinPickerMode === "dropoff" ? "Click Map..." : "Pin on Map"}
          </button>

          {dropoffLocation && (
            <button
              type="button"
              onClick={() => setDropoffLocation(null)}
              className="user-current-location-btn"
              style={{ color: "#ef4444", borderColor: "rgba(239, 68, 68, 0.3)" }}
              title="Clear drop-off location"
            >
              <X size={13} />
              Clear
            </button>
          )}
        </div>
      </div>

      {/* LOADING INDICATOR */}
      {directRoutesLoading && (
        <div className="user-route-loading" style={{ marginTop: 12 }}>
          Finding the best bus routes with H3 index...
        </div>
      )}

      {/* ERROR MESSAGE */}
      {directRoutesError && (
        <div className="user-route-error" style={{ marginTop: 12 }}>
          {directRoutesError}
        </div>
      )}

      {/* 3. MATCHED DIRECT BUS ROUTES */}
      {!directRoutesLoading && directRoutes.length > 0 && (
        <div className="direct-routes-container">
          <div className="direct-routes-header">
            <span>Direct Routes Available ({directRoutes.length})</span>
            <span style={{ fontSize: "0.68rem", color: "#64748b" }}>Ranked by walk</span>
          </div>

          {directRoutes.map((option, index) => {
            const isSelected = selectedDirectRoute?.busId === option.busId;
            const isBest = index === 0;

            return (
              <div
                key={option.busId}
                onClick={() => handleSelectDirectRoute(option)}
                className={`direct-route-card ${isSelected ? "selected" : ""}`}
              >
                <div className="direct-route-card-top">
                  <div className="direct-route-badge-row">
                    <span
                      className="direct-route-number-badge"
                      style={{ background: option.color || "#3b82f6" }}
                    >
                      Route {option.routeNumber}
                    </span>

                    {isBest && (
                      <span className="direct-route-best-pill">
                        <Sparkles size={10} />
                        Best Option
                      </span>
                    )}

                    {option.hasLiveBus && (
                      <span className="direct-route-live-pill">
                        <span className="live-pulse-dot" />
                        Live Bus
                      </span>
                    )}
                  </div>
                </div>

                <div className="direct-route-title">
                  {option.originCity} ➔ {option.destinationCity}
                </div>

                {/* TIMELINE */}
                <div className="direct-route-timeline">
                  <div className="timeline-step">
                    <span className="timeline-dot walk" />
                    <span>
                      Walk <strong>~{option.pickupWalkMeters}m</strong> to {option.boardStopName}
                    </span>
                  </div>

                  <div className="timeline-step">
                    <span className="timeline-dot bus" />
                    <span>
                      Ride <strong>Route {option.routeNumber}</strong>
                      {option.rideDistanceKm > 0 ? (
                        <> (~{option.rideDistanceKm} km)</>
                      ) : (
                        <> ({option.totalRideStops} zones)</>
                      )}
                    </span>
                  </div>

                  <div className="timeline-step">
                    <span className="timeline-dot dest" />
                    <span>
                      Alight at {option.alightStopName} • Walk <strong>~{option.dropoffWalkMeters}m</strong> to destination
                    </span>
                  </div>
                </div>

                <div className="direct-route-footer">
                  <span>
                    Total Walking: <strong>{option.totalWalkMeters}m</strong>
                  </span>
                  <span style={{ color: "#3b82f6", fontWeight: 600 }}>
                    {isSelected ? "Route Displayed ✓" : "Click to view route ➔"}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* EMPTY RESULTS STATE */}
      {!directRoutesLoading &&
        pickupLocation &&
        dropoffLocation &&
        directRoutes.length === 0 && (
          <div
            className="user-waypoints-empty"
            style={{ marginTop: 14, padding: 14, background: "rgba(239, 68, 68, 0.05)", borderColor: "rgba(239, 68, 68, 0.2)" }}
          >
            <div style={{ color: "#f87171", fontWeight: 700, marginBottom: 4 }}>
              No direct bus found within ~600m walking distance.
            </div>
            <div style={{ color: "#94a3b8", fontSize: "0.72rem" }}>
              These locations may require a transfer journey (coming in Phase 2!).
            </div>
          </div>
        )}
    </>
  );
}
