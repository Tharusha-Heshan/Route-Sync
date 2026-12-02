import React from "react";
import { LocateFixed, MapPin, MapPinned, X } from "lucide-react";
import NominatimPlacePicker from "@/components/places/NominatimPlacePicker";

/**
 * "Your stop": where the passenger will get on. Shared by the bus list and the bus detail.
 */
export default function PassengerLocationField({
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
  const isPinning = pinPickerMode === "stop";
  const canPin = typeof setPinPickerMode === "function";

  return (
    <div className="ui-field">
      <div className="stop-field-head">
        <span className="ui-label">Your stop</span>
        {canPin && (
          <button
            type="button"
            onClick={() => setPinPickerMode(isPinning ? null : "stop")}
            className={`ui-btn ui-btn--ghost ui-btn--sm stop-field-pin ${isPinning ? "is-active" : ""}`}
            aria-pressed={isPinning}
            title="Click the map where you will get on"
          >
            <MapPinned size={14} />
            {isPinning ? "Click the map" : passengerLocation ? "Move pin" : "Pin on map"}
          </button>
        )}
      </div>

      {passengerLocation ? (
        <div className="location-chip">
          <MapPin size={16} />
          <div className="location-chip-text">
            <span>{passengerLocation.placeName || "Pinned location"}</span>
            <span className="ui-mono ui-muted">
              {Number(passengerLocation.latitude).toFixed(5)}, {Number(passengerLocation.longitude).toFixed(5)}
            </span>
          </div>
          <button
            type="button"
            onClick={handleClearPassengerLocation}
            className="ui-icon-btn"
            aria-label="Clear your stop"
          >
            <X size={16} />
          </button>
        </div>
      ) : (
        <div className="stop-field-inputs">
          <NominatimPlacePicker
            value={passengerLocation}
            placeholder="Search where you will get on"
            icon={MapPin}
            ariaLabel="Your stop"
            onSelect={(location) => {
              setPassengerLocation(location);
              setPassengerLocationError(null);
              if (isPinning) setPinPickerMode(null);
            }}
          />
          <button
            type="button"
            onClick={() => {
              if (isPinning) setPinPickerMode(null);
              handleUsePassengerCurrentLocation();
            }}
            disabled={passengerLocationLoading}
            className="ui-btn ui-btn--secondary"
            title="Use my current location"
          >
            <LocateFixed size={16} />
            {passengerLocationLoading ? "Finding" : "Me"}
          </button>
        </div>
      )}

      {passengerLocationError && <div className="ui-notice ui-notice--error">{passengerLocationError}</div>}
    </div>
  );
}
