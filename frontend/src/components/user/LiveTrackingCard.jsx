import React from "react";
import { Bus, MapPin, LocateFixed, X } from "lucide-react";
import NominatimPlacePicker from "../common/NominatimPlacePicker";

export default function LiveTrackingCard({
  selectedBus,
  liveSelectedBus,
  passengerLocation,
  passengerLocationLoading,
  passengerLocationError,
  passengerRouteWarning,
  passengerRouteDistance,
  busDistance,
  busEta,
  busEtaLoading,
  busEtaError,
  handleUsePassengerCurrentLocation,
  handleClearPassengerLocation,
  setPassengerLocation,
  setPassengerLocationError,
}) {
  if (!selectedBus) return null;

  return (
    <div className="user-selected-bus-details">
      {/* BUS HEADER */}
      <div className="user-selected-bus-header">
        <div className="user-selected-bus-status-icon">
          <Bus size={16} />
        </div>

        <div className="user-selected-bus-heading">
          <strong>{selectedBus.plateNumber || selectedBus.id}</strong>
          <span>Route {selectedBus.routeNumber || "—"}</span>
        </div>

        <span className={liveSelectedBus ? "user-bus-online" : "user-bus-offline"}>
          {liveSelectedBus ? "LIVE" : "OFFLINE"}
        </span>
      </div>

      {passengerRouteWarning && (
        <div className="user-route-warning">
          <MapPin size={15} />
          <div>
            <strong>Location is outside the bus route</strong>
            <span>{passengerRouteWarning}</span>
            {passengerRouteDistance !== null && (
              <small>
                Your location is approximately {(passengerRouteDistance / 1000).toFixed(1)} km
                from the bus route.
              </small>
            )}
          </div>
        </div>
      )}

      {/* ROUTE */}
      {(() => {
        const isLiveBus = Boolean(liveSelectedBus);
        const activeDirection = isLiveBus
          ? (selectedBus.travelDirection || "FORWARD")
          : (selectedBus.nextTripDirection || selectedBus.travelDirection || "FORWARD");
        const isReverse = activeDirection === "REVERSE";

        const originName = isReverse
          ? (selectedBus.destinationCity || selectedBus.destinationLocation?.cityName || "Destination")
          : (selectedBus.originCity || selectedBus.originLocation?.cityName || "Origin");

        const destName = isReverse
          ? (selectedBus.originCity || selectedBus.originLocation?.cityName || "Origin")
          : (selectedBus.destinationCity || selectedBus.destinationLocation?.cityName || "Destination");

        return (
          <div className="user-selected-bus-route">
            <span>{originName}</span>
            <span className="user-selected-bus-route-arrow">→</span>
            <span>{destName}</span>
          </div>
        );
      })()}

      {selectedBus.nextDepartureTime && !liveSelectedBus && (
        <div
          style={{
            margin: "0.5rem 0",
            padding: "0.45rem 0.75rem",
            borderRadius: "8px",
            background: "rgba(245, 158, 11, 0.1)",
            border: "1px solid rgba(245, 158, 11, 0.3)",
            fontSize: "0.78rem",
            color: "#fbbf24",
            display: "flex",
            alignItems: "center",
            gap: "6px",
          }}
        >
          <span>◌ Next trip scheduled to depart at <strong>{selectedBus.nextDepartureTime}</strong></span>
        </div>
      )}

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
          {passengerLocationLoading ? "Locating you..." : "Use my current location"}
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
              <strong>{passengerLocation.placeName || "Selected location"}</strong>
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
          <div className="user-route-error">{passengerLocationError}</div>
        )}
      </div>

      {/* LIVE BUS INFORMATION */}
      <div className="user-live-bus-info">
        <div className="user-live-bus-info-row">
          <span>Distance to boarding point</span>
          <strong>
            {busEtaLoading ? "Calculating..." : busDistance || "Waiting..."}
          </strong>
        </div>

        <div className="user-live-bus-info-row">
          <span>Estimated arrival</span>
          <strong>
            {busEtaLoading ? "Calculating..." : busEta || "Waiting..."}
          </strong>
        </div>

        {busEtaError && <div className="user-route-error">{busEtaError}</div>}
      </div>
    </div>
  );
}
