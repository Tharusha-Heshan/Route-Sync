import React, { useState } from "react";
import {
  LocateFixed,
  MapPin,
  Circle,
  ArrowUpDown,
  Footprints,
  ChevronDown,
  ChevronRight,
  X,
  Route,
} from "lucide-react";
import NominatimPlacePicker from "../common/NominatimPlacePicker";

const SORT_OPTIONS = [
  { value: "RECOMMENDED", label: "Recommended" },
  { value: "FASTEST", label: "Fastest" },
  { value: "MIN_TRANSFERS", label: "Fewest transfers" },
  { value: "MIN_WALK", label: "Least walking" },
];

function formatDistance(meters) {
  const m = Number(meters) || 0;
  return m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m)} m`;
}

function transferLabel(n) {
  if (n === 0) return "Direct";
  return n === 1 ? "1 transfer" : `${n} transfers`;
}

function LocationRow({ id, label, icon, value, onSelect, onClear, pinActive, onTogglePin, extra, placeholder }) {
  return (
    <div className="ui-field">
      <div className="journey-field-head">
        <label className="ui-label" htmlFor={id}>
          {label}
        </label>
        <div className="journey-field-actions">
          {extra}
          <button
            type="button"
            onClick={onTogglePin}
            className={`ui-btn ui-btn--ghost ui-btn--sm ${pinActive ? "is-active" : ""}`}
            aria-pressed={pinActive}
          >
            <MapPin size={14} />
            {pinActive ? "Click the map" : "Pin on map"}
          </button>
          {value && (
            <button type="button" onClick={onClear} className="ui-icon-btn" aria-label={`Clear ${label.toLowerCase()}`}>
              <X size={16} />
            </button>
          )}
        </div>
      </div>
      <NominatimPlacePicker value={value} placeholder={placeholder} icon={icon} ariaLabel={label} onSelect={onSelect} />
    </div>
  );
}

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
  journeyPlans = [],
  journeyLoading = false,
  journeyError = null,
  selectedJourneyPlan = null,
  handleSelectJourneyPlan,
  sortBy = "RECOMMENDED",
  setSortBy,
}) {
  const [expandedPlanId, setExpandedPlanId] = useState(null);

  const toggleExpand = (e, planId) => {
    e.stopPropagation();
    setExpandedPlanId((prev) => (prev === planId ? null : planId));
  };

  const hasBothEnds = Boolean(pickupLocation && dropoffLocation);

  return (
    <div className="planner-view">
      <div className="planner-fields journey-fields">
        <LocationRow
          id="journey-from"
          label="From"
          icon={Circle}
          placeholder="Search a stop or place"
          value={pickupLocation}
          onSelect={(location) => {
            setPickupLocation(location);
            setPinPickerMode(null);
          }}
          onClear={() => setPickupLocation(null)}
          pinActive={pinPickerMode === "pickup"}
          onTogglePin={() => setPinPickerMode((prev) => (prev === "pickup" ? null : "pickup"))}
          extra={
            <button type="button" onClick={handleUseCurrentLocation} className="ui-btn ui-btn--ghost ui-btn--sm">
              <LocateFixed size={14} />
              Me
            </button>
          }
        />

        <button
          type="button"
          onClick={handleSwap}
          className="ui-icon-btn journey-swap"
          aria-label="Swap from and to"
          title="Swap from and to"
        >
          <ArrowUpDown size={16} />
        </button>

        <LocationRow
          id="journey-to"
          label="To"
          icon={MapPin}
          placeholder="Search a stop or place"
          value={dropoffLocation}
          onSelect={(location) => {
            setDropoffLocation(location);
            setPinPickerMode(null);
          }}
          onClear={() => setDropoffLocation(null)}
          pinActive={pinPickerMode === "dropoff"}
          onTogglePin={() => setPinPickerMode((prev) => (prev === "dropoff" ? null : "dropoff"))}
        />
      </div>

      {!hasBothEnds && !journeyLoading && (
        <div className="ui-empty">
          <Route size={24} />
          <strong>Plan a trip across routes</strong>
          <span>Set where you start and where you are going. Trips can include walking and changing buses</span>
        </div>
      )}

      {journeyLoading && (
        <div className="ui-loading">
          <span className="ui-spinner" />
          Finding connections
        </div>
      )}

      {journeyError && <div className="ui-notice ui-notice--error">{journeyError}</div>}

      {!journeyLoading && journeyPlans.length > 0 && (
        <section className="planner-results" aria-label="Journey options">
          <header className="planner-results-header">
            <span className="ui-section-title">
              {journeyPlans.length === 1 ? "1 option" : `${journeyPlans.length} options`}
            </span>
            {handleClearJourney && (
              <button type="button" onClick={handleClearJourney} className="ui-btn ui-btn--ghost ui-btn--sm">
                Clear
              </button>
            )}
          </header>

          <div className="ui-chips" role="group" aria-label="Sort options">
            {SORT_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                className="ui-chip"
                aria-pressed={sortBy === opt.value}
                onClick={() => setSortBy && setSortBy(opt.value)}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <ul className="plan-list">
            {journeyPlans.map((plan, index) => {
              const isSelected = selectedJourneyPlan?.id === plan.id;
              const isExpanded = expandedPlanId === plan.id || isSelected;
              const busLegs = (plan.legs || []).filter((l) => l.legType !== "WALK");

              return (
                <li key={plan.id || index}>
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => handleSelectJourneyPlan(plan)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        handleSelectJourneyPlan(plan);
                      }
                    }}
                    className={`plan-card ${isSelected ? "is-selected" : ""}`}
                    aria-pressed={isSelected}
                  >
                    <div className="plan-card-top">
                      <div className="plan-plates">
                        {busLegs.length > 0 ? (
                          busLegs.map((leg, i) => (
                            <React.Fragment key={i}>
                              {i > 0 && <ChevronRight size={14} className="plan-plates-sep" />}
                              <span className="ui-plate">{leg.routeNumber}</span>
                            </React.Fragment>
                          ))
                        ) : (
                          <span className="ui-tag">Walk only</span>
                        )}
                      </div>
                      <div className="plan-duration">
                        <span className="ui-num">{plan.totalDurationMinutes}</span>
                        <small>min</small>
                      </div>
                    </div>

                    <div className="plan-meta">
                      <span>{transferLabel(plan.transfers)}</span>
                      <span aria-hidden="true">·</span>
                      <span className="ui-num">{formatDistance(plan.totalWalkMeters)} walk</span>
                      <span aria-hidden="true">·</span>
                      <span className="ui-num">{plan.totalTransitKm} km by bus</span>
                    </div>

                    {(index === 0 || plan.hasLiveBus) && (
                      <div className="plan-tags">
                        {index === 0 && <span className="ui-tag">Best match</span>}
                        {plan.hasLiveBus && (
                          <span className="ui-tag ui-tag--accent">
                            <span className="ui-dot ui-dot--live" />
                            Bus live now
                          </span>
                        )}
                      </div>
                    )}

                    {plan.summary && <p className="plan-summary">{plan.summary}</p>}

                    {isExpanded && plan.legs && plan.legs.length > 0 && (
                      <ol className="plan-timeline">
                        {plan.legs.map((leg, legIdx) => {
                          const isWalk = leg.legType === "WALK";
                          return (
                            <li key={legIdx} className={`plan-step ${isWalk ? "is-walk" : "is-bus"}`}>
                              <span className="plan-step-rail" aria-hidden="true" />
                              {isWalk ? (
                                <div className="plan-step-body">
                                  <span className="plan-step-title">
                                    <Footprints size={14} />
                                    Walk <span className="ui-num">{formatDistance(leg.distanceMeters)}</span>
                                  </span>
                                  <span className="plan-step-sub">to {leg.toName || "the next stop"}</span>
                                </div>
                              ) : (
                                <div className="plan-step-body">
                                  <span className="plan-step-title">
                                    <span className="ui-plate ui-plate--sm">{leg.routeNumber}</span>
                                    Board at {leg.fromName}
                                    {leg.hasLiveBus && <span className="ui-dot ui-dot--live" title="Bus is live" />}
                                  </span>
                                  <span className="plan-step-sub">
                                    Ride <span className="ui-num">{leg.durationMinutes} min</span> ·{" "}
                                    <span className="ui-num">{formatDistance(leg.distanceMeters)}</span>, get off at{" "}
                                    {leg.toName}
                                  </span>
                                </div>
                              )}
                            </li>
                          );
                        })}
                      </ol>
                    )}

                    {!isSelected && plan.legs && plan.legs.length > 0 && (
                      <button
                        type="button"
                        onClick={(e) => toggleExpand(e, plan.id)}
                        className="plan-expand"
                        aria-expanded={isExpanded}
                      >
                        {isExpanded ? "Hide steps" : "Show steps"}
                        <ChevronDown size={14} className={isExpanded ? "is-flipped" : ""} />
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {!journeyLoading && !journeyError && hasBothEnds && journeyPlans.length === 0 && (
        <div className="ui-empty">
          <strong>No connection found</strong>
          <span>Try a start or end point closer to a main road or bus stand</span>
        </div>
      )}
    </div>
  );
}
