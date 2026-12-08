import React, { useState } from "react";
import {
  LocateFixed,
  MapPin,
  Circle,
  ArrowUpDown,
  Footprints,
  ChevronDown,
  ChevronRight,
  ArrowRight,
  X,
  Route,
  Flag,
  CircleCheck,
  TriangleAlert,
  CircleX,
} from "lucide-react";
import NominatimPlacePicker from "@/components/places/NominatimPlacePicker";
import { SOON_MINUTES } from "@/features/passenger/lib/busProgress";
import { BLOCKING_STATUSES, clockAt, formatClock, formatWait, journeyRisk } from "@/features/passenger/lib/journeyTiming";
import DemoBusTag from "@/components/bus/DemoBusTag";
import { isDemoBus } from "@/lib/demoBus";
import { legColorsByIndex } from "@/features/passenger/lib/journeyMapRoute";

const RISK_ICONS = { good: CircleCheck, warning: TriangleAlert, danger: CircleX };

/** Bordered status box: can the passenger catch every bus, and what to do. */
function StatusBox({ risk }) {
  if (!risk) return null;
  return (
    <div className={`plan-status is-${risk.level}`} role={risk.level === "good" ? undefined : "status"}>
      <span className="plan-status-icon" aria-hidden="true">
        {React.createElement(RISK_ICONS[risk.level], { size: 16 })}
      </span>
      <span className="plan-status-text">
        <strong>{risk.title}</strong>
        <span>{risk.message}</span>
      </span>
    </div>
  );
}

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

const BLOCKING = BLOCKING_STATUSES;

/** Live state of the first bus, like the Find a bus list. Problems and "leave in" show in the status box. */
function FirstBusTag({ firstBus, departAt }) {
  if (!firstBus) return null;
  switch (firstBus.status) {
    case "arriving":
      return <span className="ui-tag ui-tag--accent"><span className="ui-dot ui-dot--live" />Bus arriving</span>;
    case "live":
      return (
        <span className={`ui-tag ${firstBus.busEtaMin <= SOON_MINUTES ? "ui-tag--accent" : ""}`}>
          <span className="ui-dot ui-dot--live" />
          Bus in <span className="ui-num">{Math.round(firstBus.busEtaMin)} min</span>
        </span>
      );
    case "scheduled":
      return (
        <span className="ui-tag">
          Bus ~<span className="ui-num">{clockAt(departAt, firstBus.busEtaMin)}</span> (scheduled)
        </span>
      );
    default:
      return null;
  }
}

/** First line under a bus step: when the bus reaches the boarding point and the wait. */
function BoardingLine({ t, departAt }) {
  switch (t?.status) {
    case "arriving":
      return <span className="plan-step-sub plan-step-live">Bus is at the stop now</span>;
    case "live":
      return (
        <span className="plan-step-sub plan-step-live">
          Arrives ~<span className="ui-num">{clockAt(departAt, t.busEtaMin)}</span> (in{" "}
          <span className="ui-num">{Math.round(t.busEtaMin)} min</span>)
          {t.waitMin >= 1 && (
            <>
              {" "}· wait <span className="ui-num">{formatWait(t.waitMin)}</span>
            </>
          )}
          {t.source === "traffic" && " · with traffic"}
        </span>
      );
    case "scheduled":
      return (
        <span className="plan-step-sub">
          Leaves its first stop at <span className="ui-num">{t.departure}</span>, here ~
          <span className="ui-num">{clockAt(departAt, t.busEtaMin)}</span>
          {t.waitMin >= 1 && (
            <>
              {" "}· wait <span className="ui-num">{formatWait(t.waitMin)}</span>
            </>
          )}
        </span>
      );
    case "passed":
      return <span className="plan-step-sub plan-step-warn">This bus has already passed the stop</span>;
    case "will-miss":
      return (
        <span className="plan-step-sub plan-step-warn">
          The bus gets here ~<span className="ui-num">{t.earlyByMin} min</span> before you do
        </span>
      );
    case "other-direction":
      return <span className="plan-step-sub plan-step-warn">This bus is running the other way right now</span>;
    case "unavailable":
      return (
        <span className="plan-step-sub plan-step-warn">
          No bus on this route is live or due to leave, so this leg can't be timed
        </span>
      );
    default:
      return null;
  }
}

/** The runner-up bus combination: what to take if the passenger misses the chosen bus. */
function NextBusHint({ plan }) {
  const next = plan.nextVariant;
  const timing = plan.timing;
  if (!next || !timing || timing.blocked) return null;
  // First leg that uses a different bus than the chosen combination.
  const idx = (next.legs || []).findIndex(
    (l, i) => l.legType !== "WALK" && l.busId !== plan.legs?.[i]?.busId
  );
  if (idx < 0) return null;
  const leg = next.legs[idx];
  const t = next.timing.legs[idx];
  if (t?.busEtaMin == null) return null;
  return (
    <p className="plan-next">
      If you miss it, the next bus reaches {leg.fromName} ~
      <span className="ui-num">{clockAt(next.timing.departAt, t.busEtaMin)}</span> and you arrive ~
      <span className="ui-num">{formatClock(next.timing.arriveAt)}</span>
    </p>
  );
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
  goneOptionCount = 0,
}) {
  const [expandedPlanId, setExpandedPlanId] = useState(null);

  const toggleExpand = (e, planId) => {
    e.stopPropagation();
    setExpandedPlanId((prev) => (prev === planId ? null : planId));
  };

  const hasBothEnds = Boolean(pickupLocation && dropoffLocation);
  // Options arrive ranked with reachable ones first; only a reachable option can be the best match.
  const bestMatchId = journeyPlans.find((p) => !p.timing?.blocked)?.id ?? null;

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
              const legColors = legColorsByIndex(plan);
              const busLegColors = [...legColors.values()];
              const timing = plan.timing;
              const departAt = timing?.departAt;
              const risk = journeyRisk(plan);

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
                    className={`plan-card ${isSelected ? "is-selected" : ""} ${risk ? `risk-${risk.level}` : ""}`}
                    aria-pressed={isSelected}
                  >
                    <div className="plan-card-top">
                      <div className="plan-plates">
                        {busLegs.length > 0 ? (
                          busLegs.map((leg, i) => (
                            <React.Fragment key={i}>
                              {i > 0 && <ChevronRight size={14} className="plan-plates-sep" />}
                              <span className="ui-plate" style={{ background: busLegColors[i], color: "#fff" }}>
                                {leg.routeNumber}
                              </span>
                            </React.Fragment>
                          ))
                        ) : (
                          <span className="ui-tag">Walk only</span>
                        )}
                        {busLegs.some(isDemoBus) && <DemoBusTag />}
                      </div>
                      <div className="plan-duration">
                        <span className="ui-num">{plan.totalDurationMinutes}</span>
                        <small>min</small>
                      </div>
                    </div>

                    {timing && (
                      <div className="plan-times">
                        {timing.blocked ? (
                          <span className="ui-muted">No arrival time</span>
                        ) : (
                          <>
                            <span className="ui-num">{formatClock(timing.departAt)}</span>
                            <ArrowRight size={14} aria-hidden="true" />
                            <span>
                              {timing.isEstimate ? "Arrive ~" : "Arrive "}
                              <span className="ui-num">{formatClock(timing.arriveAt)}</span>
                            </span>
                          </>
                        )}
                      </div>
                    )}

                    <StatusBox risk={risk} />

                    <div className="plan-meta">
                      <span>{transferLabel(plan.transfers)}</span>
                      <span aria-hidden="true">·</span>
                      <span className="ui-num">{formatDistance(plan.totalWalkMeters)} walk</span>
                      <span aria-hidden="true">·</span>
                      <span className="ui-num">{plan.totalTransitKm} km by bus</span>
                    </div>

                    {(plan.id === bestMatchId || timing?.firstBus || plan.hasLiveBus) && (
                      <div className="plan-tags">
                        {plan.id === bestMatchId && <span className="ui-tag">Best match</span>}
                        {timing?.firstBus ? (
                          <FirstBusTag firstBus={timing.firstBus} departAt={timing.departAt} />
                        ) : (
                          plan.hasLiveBus && (
                            <span className="ui-tag ui-tag--accent">
                              <span className="ui-dot ui-dot--live" />
                              Bus live now
                            </span>
                          )
                        )}
                      </div>
                    )}

                    <NextBusHint plan={plan} />

                    {plan.summary && <p className="plan-summary">{plan.summary}</p>}

                    {isExpanded && plan.legs && plan.legs.length > 0 && (
                      <ol className="plan-timeline">
                        {plan.legs.map((leg, legIdx) => {
                          const isWalk = leg.legType === "WALK";
                          const t = timing?.legs?.[legIdx];
                          const hasTime = t && t.startMin != null && t.status !== "blocked";
                          return (
                            <li
                              key={legIdx}
                              className={`plan-step ${isWalk ? "is-walk" : "is-bus"}`}
                              style={isWalk ? undefined : { "--leg-color": legColors.get(legIdx) }}
                            >
                              <span className="plan-step-rail" aria-hidden="true" />
                              {isWalk ? (
                                <div className="plan-step-body">
                                  <span className="plan-step-title">
                                    <Footprints size={14} />
                                    Walk <span className="ui-num">{formatDistance(leg.distanceMeters)}</span>
                                    <span className="ui-num">· {leg.durationMinutes} min</span>
                                  </span>
                                  <span className="plan-step-sub">to {leg.toName || "the next stop"}</span>
                                </div>
                              ) : (
                                <div className="plan-step-body">
                                  <span className="plan-step-title">
                                    <span
                                      className="ui-plate ui-plate--sm"
                                      style={{ background: legColors.get(legIdx), color: "#fff" }}
                                    >
                                      {leg.routeNumber}
                                    </span>
                                    Board at {leg.fromName}
                                    {leg.hasLiveBus && <span className="ui-dot ui-dot--live" title="Bus is live" />}
                                    {isDemoBus(leg) && <DemoBusTag />}
                                  </span>
                                  <BoardingLine t={t} departAt={departAt} />
                                  <span className="plan-step-sub">
                                    Ride{" "}
                                    <span className="ui-num">
                                      {hasTime && !BLOCKING.has(t.status)
                                        ? Math.round(t.endMin - t.startMin)
                                        : leg.durationMinutes}{" "}
                                      min
                                    </span>{" "}
                                    · <span className="ui-num">{formatDistance(leg.distanceMeters)}</span>, get off at{" "}
                                    {leg.toName}
                                    {hasTime && !BLOCKING.has(t.status) && (
                                      <>
                                        {" "}~<span className="ui-num">{clockAt(departAt, t.endMin)}</span>
                                      </>
                                    )}
                                  </span>
                                </div>
                              )}
                              {hasTime && !BLOCKING.has(t.status) && (
                                <span className="plan-step-time ui-num">{clockAt(departAt, t.startMin)}</span>
                              )}
                            </li>
                          );
                        })}
                        {timing && !timing.blocked && (
                          <li className="plan-step is-end">
                            <span className="plan-step-rail" aria-hidden="true" />
                            <div className="plan-step-body">
                              <span className="plan-step-title">
                                <Flag size={14} />
                                {timing.isEstimate ? "Arrive around" : "Arrive"}
                              </span>
                              {timing.isEstimate && (
                                <span className="plan-step-sub ui-muted">
                                  Includes a bus that hasn't left yet, timed from its departure
                                </span>
                              )}
                            </div>
                            <span className="plan-step-time ui-num">{formatClock(timing.arriveAt)}</span>
                          </li>
                        )}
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

      {!journeyLoading && !journeyError && hasBothEnds && journeyPlans.length === 0 &&
        (goneOptionCount > 0 ? (
          <div className="ui-empty">
            <strong>The buses for this trip have already passed</strong>
            <span>No bus on these routes can still reach you. Options come back here when the next bus is on its way</span>
          </div>
        ) : (
          <div className="ui-empty">
            <strong>No connection found</strong>
            <span>Try a start or end point closer to a main road or bus stand</span>
          </div>
        ))}
    </div>
  );
}
