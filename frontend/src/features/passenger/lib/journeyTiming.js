// Approximate timeline for a journey plan, starting now.
// Each bus leg's arrival comes from the same along-route estimate as "Find a bus" (getBusProgress),
// a scheduled departure when the bus is offline, or the planner's travel time when nothing is known.

import { getBusProgress, withTrafficEta, DEFAULT_SPEED_KMH } from "./busProgress";

const ON_ITS_WAY = new Set(["approaching", "soon", "arriving"]);

/** Leg statuses that make a bus combination impossible to ride right now. */
export const BLOCKING_STATUSES = new Set(["passed", "will-miss", "other-direction", "unavailable"]);

function boardCoord(leg) {
  return { latitude: Number(leg.fromLat), longitude: Number(leg.fromLng) };
}

function alightCoord(leg) {
  return { latitude: Number(leg.toLat), longitude: Number(leg.toLng) };
}

function isLiveBus(bus) {
  if (!bus || bus.active === false) return false;
  const lat = Number(bus.latitude);
  const lng = Number(bus.longitude);
  return Number.isFinite(lat) && Number.isFinite(lng) && !(lat === 0 && lng === 0);
}

function runsLegDirection(bus, leg) {
  const legDir = leg.travelDirection || "FORWARD";
  return (bus.travelDirection || "FORWARD") === legDir;
}

/**
 * Where a live bus is relative to a leg's boarding point.
 * Returns null when the bus is not live; status "other-direction" when it is running the other way.
 */
export function getLegBoardProgress(leg, liveBus) {
  if (!leg || leg.legType === "WALK" || !isLiveBus(liveBus)) return null;
  if (!runsLegDirection(liveBus, leg)) return { status: "other-direction", etaMinutes: null };
  return getBusProgress(liveBus, boardCoord(leg));
}

// A bus that is not live yet counts as leaving now for this long after its departure time.
export const DEPARTURE_GRACE_MIN = 5;

/**
 * Minutes from now until "HH:mm". A slightly late start counts as now, a time more than an hour
 * ago is read as tomorrow, anything in between means the bus has already left (returns null).
 */
function minutesUntilClock(hhmm, nowMs) {
  const match = /^(\d{1,2}):(\d{2})/.exec(String(hhmm || "").trim());
  if (!match) return null;
  const dep = new Date(nowMs);
  dep.setHours(Number(match[1]), Number(match[2]), 0, 0);
  let diff = (dep.getTime() - nowMs) / 60000;
  if (diff < -60) diff += 24 * 60;
  if (diff < -DEPARTURE_GRACE_MIN) return null;
  return Math.max(0, diff);
}

/** Arrival of a not-yet-departed bus at the leg's boarding point, from its scheduled departure. */
function scheduledBoardEta(leg, bus, nowMs) {
  const departure = bus?.nextDepartureTime || leg.nextDepartureTime;
  if (!departure) return null;
  const nextDir = bus?.nextTripDirection || leg.nextTripDirection || leg.travelDirection || "FORWARD";
  if (nextDir !== (leg.travelDirection || "FORWARD")) return { otherDirection: true };
  const untilDeparture = minutesUntilClock(departure, nowMs);
  if (untilDeparture == null) return null; // already left without sharing GPS: not considered
  const metersPerMinute = (DEFAULT_SPEED_KMH * 1000) / 60;
  const driveMinutes = (Number(leg.metersFromRouteStart) || 0) / metersPerMinute;
  return { eta: Math.round(untilDeparture + driveMinutes), departure };
}

/**
 * @param plan        JourneyPlan from /api/journey/plan
 * @param busesById   Map of busId -> bus from the WebSocket feed
 * @param nowMs       current time
 * @param options     { trafficEta } refines the first bus leg's arrival (selected plan only)
 */
export function computeJourneyTiming(plan, busesById, nowMs, options = {}) {
  const legs = Array.isArray(plan?.legs) ? plan.legs : [];
  let t = 0; // minutes from now when the passenger is ready at the current point
  let blocked = false;
  let isEstimate = false;
  let firstBus = null;
  let leaveInMin = null;
  let seenTransit = false;

  const out = legs.map((leg) => {
    if (blocked) return { status: "blocked" };

    if (leg.legType === "WALK") {
      const startMin = t;
      t += Number(leg.durationMinutes) || 0;
      return { status: "walk", startMin, endMin: t };
    }

    const isFirstTransit = !seenTransit;
    seenTransit = true;
    const readyMin = t;
    const bus = busesById?.get(leg.busId);
    const ride = Math.max(1, Number(leg.durationMinutes) || 1);
    let result;

    let boardProgress = getLegBoardProgress(leg, bus);
    if (boardProgress && isFirstTransit && options.trafficEta) {
      boardProgress = withTrafficEta(boardProgress, options.trafficEta);
    }

    if (boardProgress?.status === "other-direction") {
      result = { status: "other-direction", readyMin };
    } else if (boardProgress?.status === "passed") {
      result = { status: "passed", readyMin };
    } else if (boardProgress && ON_ITS_WAY.has(boardProgress.status)) {
      const busEta = boardProgress.etaMinutes;
      if (busEta < readyMin) {
        result = { status: "will-miss", readyMin, busEtaMin: busEta, earlyByMin: Math.max(1, Math.round(readyMin - busEta)) };
      } else {
        // Ride time from the bus's live speed: the difference between its ETAs at both ends of the leg.
        const rawBoard = getBusProgress(bus, boardCoord(leg));
        const rawAlight = getBusProgress(bus, alightCoord(leg));
        const liveRide =
          ON_ITS_WAY.has(rawAlight.status) && ON_ITS_WAY.has(rawBoard.status)
            ? rawAlight.etaMinutes - rawBoard.etaMinutes
            : null;
        const rideMin = liveRide != null && liveRide >= 1 ? liveRide : ride;
        result = {
          status: boardProgress.status === "arriving" ? "arriving" : "live",
          readyMin,
          busEtaMin: busEta,
          waitMin: busEta - readyMin,
          startMin: busEta,
          endMin: busEta + rideMin,
          source: boardProgress.source === "traffic" ? "traffic" : "live",
        };
      }
    } else {
      const scheduled = scheduledBoardEta(leg, bus, nowMs);
      if (scheduled?.otherDirection) {
        result = { status: "other-direction", readyMin };
      } else if (scheduled) {
        isEstimate = true;
        if (scheduled.eta < readyMin) {
          result = { status: "will-miss", readyMin, busEtaMin: scheduled.eta, earlyByMin: Math.max(1, Math.round(readyMin - scheduled.eta)), source: "schedule" };
        } else {
          result = {
            status: "scheduled",
            readyMin,
            busEtaMin: scheduled.eta,
            waitMin: scheduled.eta - readyMin,
            startMin: scheduled.eta,
            endMin: scheduled.eta + ride,
            departure: scheduled.departure,
            source: "schedule",
          };
        }
      } else {
        // Not live and no upcoming departure (finished or not running): not considered.
        result = { status: "unavailable", readyMin };
      }
    }

    if (BLOCKING_STATUSES.has(result.status)) {
      blocked = true;
    } else {
      t = result.endMin;
    }

    if (isFirstTransit) {
      firstBus = { routeNumber: leg.routeNumber, ...result };
      if (result.busEtaMin != null && result.status !== "will-miss") {
        leaveInMin = Math.max(0, Math.round(result.busEtaMin - readyMin));
      }
    }

    return result;
  });

  return {
    legs: out,
    departAt: new Date(nowMs),
    arriveMin: blocked ? null : t,
    arriveAt: blocked ? null : new Date(nowMs + t * 60000),
    isEstimate,
    blocked,
    firstBus,
    leaveInMin,
  };
}

function totalWaitMin(timing) {
  return timing.legs.reduce((sum, l) => sum + (l.waitMin > 0 ? l.waitMin : 0), 0);
}

function compareVariants(a, b) {
  return (
    a.timing.arriveMin - b.timing.arriveMin ||
    totalWaitMin(a.timing) - totalWaitMin(b.timing) ||
    (a.totalWalkMeters || 0) - (b.totalWalkMeters || 0)
  );
}

/**
 * Time every bus combination of a journey option and choose the one that reaches the destination
 * earliest while every bus in it can still be caught in sequence. Picking the earliest reachable
 * combination is the same as trying buses from the earliest to reach each stop onwards.
 *
 * @param trafficFor (variant) => trafficEta | null, refines the first bus leg of that variant
 * @returns the chosen variant with the option's stable id, its timing, and the runner-up as nextVariant
 */
export function pickBestVariant(plan, busesById, nowMs, trafficFor = () => null) {
  const variants = Array.isArray(plan?.alternatives) && plan.alternatives.length > 0 ? plan.alternatives : [plan];
  const timed = variants.map((v) => ({
    ...v,
    timing: computeJourneyTiming(v, busesById, nowMs, { trafficEta: trafficFor(v) }),
  }));

  const reachable = timed.filter((v) => !v.timing.blocked).sort(compareVariants);
  const fallback =
    timed.find((v) => (v.variantKey || "") === (plan.variantKey || "")) || timed[0];
  const best = reachable[0] || fallback;
  const next = reachable[1] || null;

  // Every combination is impossible because a bus has already passed its stop (or, for the first bus,
  // will pass before the passenger can walk there). Such options are not shown at all.
  const busesGone =
    reachable.length === 0 &&
    timed.every((v) =>
      v.timing.legs.some(
        (l) => l.status === "passed" || (l.status === "will-miss" && v.timing.firstBus?.status === "will-miss")
      )
    );

  return {
    ...best,
    alternatives: undefined,
    id: plan.id,
    timing: best.timing,
    busesGone,
    reachableCount: reachable.length,
    variantCount: timed.length,
    nextVariant: next ? { legs: next.legs, timing: next.timing, variantKey: next.variantKey } : null,
  };
}

/** Less spare time than this at any bus counts as a risk of missing it. */
export const TIGHT_CONNECTION_MIN = 3;

const ORDINALS = ["first", "second", "third", "fourth"];

/** "Your bus" for a one-bus trip, otherwise "Your first bus", "Your second bus", ... */
export function busName(index, total, { capital = true } = {}) {
  const name = total <= 1 ? "your bus" : `your ${ORDINALS[index] || `${index + 1}th`} bus`;
  return capital ? name.charAt(0).toUpperCase() + name.slice(1) : name;
}

/**
 * How safe a timed journey is, for colouring its card:
 *  - "danger":  some bus can't be caught (passed, gets there first, not running, wrong direction)
 *  - "warning": every bus can be caught, but with under TIGHT_CONNECTION_MIN minutes to spare somewhere
 *  - "good":    every bus can be caught with time to spare
 * Returns { level, title, message } or null when the plan has no timing. Buses are named by their place
 * in the trip ("Your second bus"), never by route number.
 */
export function journeyRisk(plan) {
  const timing = plan?.timing;
  if (!timing) return null;
  const legs = plan.legs || [];
  const totalBuses = legs.filter((l) => l.legType !== "WALK").length;
  let busIndex = -1;
  let tightest = null;
  const cantMake = (message) => ({ level: "danger", title: "Can't make this trip", message });

  for (let i = 0; i < legs.length; i++) {
    const leg = legs[i];
    if (leg.legType === "WALK") continue;
    busIndex += 1;
    const t = timing.legs?.[i];
    if (!t) continue;
    const who = busName(busIndex, totalBuses);
    const where = leg.fromName || "the stop";

    switch (t.status) {
      case "passed":
        return cantMake(`${who} has already passed ${where}.`);
      case "will-miss":
        return cantMake(`${who} reaches ${where} about ${t.earlyByMin} min before you can get there.`);
      case "unavailable":
        return cantMake(`${who} isn't running or due to leave right now.`);
      case "other-direction":
        return cantMake(`${who} is running the other way right now.`);
      default:
        break;
    }

    if (t.waitMin != null && t.waitMin < TIGHT_CONNECTION_MIN && (!tightest || t.waitMin < tightest.waitMin)) {
      tightest = { waitMin: t.waitMin, who, where, first: busIndex === 0 };
    }
  }

  if (timing.blocked) return cantMake("One of the buses can't be caught right now.");

  if (tightest) {
    const spare = Math.max(0, Math.round(tightest.waitMin));
    const spareText = spare <= 0 ? "no time to spare" : `only ${spare} min to spare`;
    return {
      level: "warning",
      title: tightest.first ? "Hurry to the stop" : "Tight change",
      message: `${spareText.charAt(0).toUpperCase()}${spareText.slice(1)} to catch ${tightest.who.charAt(0).toLowerCase()}${tightest.who.slice(1)} at ${tightest.where}.`,
    };
  }

  const leave = timing.leaveInMin;
  return {
    level: "good",
    title: leave == null ? "On track" : leave <= 0 ? "Leave now" : `Leave in ${formatWait(leave)}`,
    message: totalBuses > 1 ? "Every bus can be caught with time to spare." : "You can catch the bus with time to spare.",
  };
}

/** Same colours for a bus in Find a bus, judged from the passenger's stop (null when no stop is set). */
export function busRisk(bus, hasStop) {
  if (!hasStop || !bus?.progress) return null;
  switch (bus.progress.status) {
    case "approaching":
    case "soon":
      return { level: "good" };
    case "arriving":
      return { level: "warning", message: "At your stop now" };
    case "off-route":
      return { level: "warning", message: "Bus location unclear" };
    case "not-on-route":
    case "no-stop-here":
      return { level: "danger" };
    default:
      return null;
  }
}

const minute = (m) => Math.round(Number(m) || 0);

/**
 * Order journey options: every reachable option before any blocked one, then by the chosen sort.
 * Scores use whole minutes so cards don't swap on seconds-level changes between live ticks.
 */
export function rankJourneyPlans(plans, sortBy = "RECOMMENDED") {
  const mode = String(sortBy || "RECOMMENDED").toUpperCase();
  const indexed = plans.map((p, i) => ({ p, i }));
  const arrive = (p) => (p.timing && !p.timing.blocked ? minute(p.timing.arriveMin) : Infinity);

  const byMode = (a, b) => {
    switch (mode) {
      case "FASTEST":
        return arrive(a) - arrive(b) || a.transfers - b.transfers;
      case "MIN_TRANSFERS":
        return a.transfers - b.transfers || a.totalWalkMeters - b.totalWalkMeters || arrive(a) - arrive(b);
      case "MIN_WALK":
        return a.totalWalkMeters - b.totalWalkMeters || a.transfers - b.transfers || arrive(a) - arrive(b);
      case "RECOMMENDED":
      default: {
        const score = (p) => p.transfers * 18 + arrive(p) + minute((p.totalWalkMeters || 0) / 80);
        return score(a) - score(b);
      }
    }
  };

  return indexed
    .sort((x, y) => {
      const bx = x.p.timing?.blocked ? 1 : 0;
      const by = y.p.timing?.blocked ? 1 : 0;
      if (bx !== by) return bx - by;
      if (bx === 1) return x.i - y.i; // keep the backend order among blocked options
      return byMode(x.p, y.p) || x.i - y.i;
    })
    .map(({ p }) => p);
}

export function formatClock(dateOrMs) {
  if (dateOrMs == null) return "—";
  const d = dateOrMs instanceof Date ? dateOrMs : new Date(dateOrMs);
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

/** Clock time `minutes` from `base`. */
export function clockAt(base, minutes) {
  if (base == null || minutes == null) return "—";
  return formatClock(new Date(base.getTime() + Math.round(minutes) * 60000));
}

export function formatWait(minutes) {
  const m = Math.round(Number(minutes) || 0);
  if (m <= 0) return "no wait";
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r ? `${h} h ${r} min` : `${h} h`;
}
