import { decodePolyline } from "@/lib/routeDirections";

function parsePolyline(polyline) {
  if (!polyline) return [];
  const poly = String(polyline).trim();
  try {
    return poly.startsWith("[") && poly.endsWith("]") ? JSON.parse(poly) : decodePolyline(poly);
  } catch {
    return [];
  }
}

// One colour per bus in the trip, in riding order, so consecutive buses never share a colour
// (route colours from the backend can repeat).
const LEG_COLORS = ["#2563EB", "#16A34A", "#9333EA", "#DB2777"];

/** Colour of each transit leg (map line, badge, timeline), keyed by the leg's index in plan.legs. */
export function legColorsByIndex(plan) {
  const colors = new Map();
  let busIndex = 0;
  (plan?.legs || []).forEach((leg, idx) => {
    if (leg.legType === "WALK") return;
    colors.set(idx, LEG_COLORS[busIndex % LEG_COLORS.length]);
    busIndex += 1;
  });
  return colors;
}

/**
 * Faint outline of each bus's whole route in the chain, drawn under the ridden parts so the passenger
 * sees where each bus comes from and goes. Uses the stored polylines from the live feed (no Google calls);
 * when a bus is not in the feed, another live bus on the same route stands in.
 */
export function buildRouteSilhouettes(plan, busesById) {
  if (!busesById) return [];
  const colors = legColorsByIndex(plan);
  const seen = new Set();
  const out = [];
  for (const [idx, leg] of (plan?.legs || []).entries()) {
    if (leg.legType === "WALK" || seen.has(leg.routeNumber)) continue;
    let bus = busesById.get(leg.busId);
    if (!bus?.routePolyline) {
      bus = [...busesById.values()].find((b) => b.routeNumber === leg.routeNumber && b.routePolyline);
    }
    const path = parsePolyline(bus?.routePolyline);
    if (path.length < 2) continue;
    seen.add(leg.routeNumber);
    out.push({ path, color: colors.get(idx), routeNumber: leg.routeNumber });
  }
  return out;
}

/**
 * Map drawing for a journey option: one coloured segment per bus leg, dashed walks between
 * buses, and markers where to board, change and get off.
 *
 * @returns { route, directRoute } - route for the map; directRoute (dev inspector data) only
 *          for a single-bus option, otherwise null
 */
export function buildJourneyMapRoute(plan, busesById) {
    const segments = [];
    const stopMarkers = [];
    const allPoints = [];
    const colors = legColorsByIndex(plan);

    (plan.legs || []).forEach((leg, idx) => {
      if (leg.legType === "TRANSIT") {
        let path = [];
        if (leg.polyline) {
          const poly = leg.polyline.trim();
          if (poly.startsWith("[") && poly.endsWith("]")) {
            path = JSON.parse(poly);
          } else {
            path = decodePolyline(poly);
          }
        }

        if (path.length > 0) {
          segments.push({
            type: "TRANSIT",
            path,
            color: colors.get(idx),
            routeNumber: leg.routeNumber,
          });
          allPoints.push(...path);
        }

        // Boarding stop marker for this transit leg
        const isInitialBoard = stopMarkers.length === 0;
        const fromLat = Number(leg.fromLat);
        const fromLng = Number(leg.fromLng);
        if (Number.isFinite(fromLat) && Number.isFinite(fromLng) && (fromLat !== 0 || fromLng !== 0)) {
          stopMarkers.push({
            lat: fromLat,
            lng: fromLng,
            name: `${isInitialBoard ? "Board" : "Change to"} ${leg.routeNumber} at ${leg.fromName || "the stop"}`,
            type: isInitialBoard ? "origin" : "transfer",
            details: `Towards ${leg.toName}`,
          });
        }

        // Check if this is the final transit leg
        const isLastTransit = !plan.legs.slice(idx + 1).some((l) => l.legType === "TRANSIT");
        if (isLastTransit) {
          const toLat = Number(leg.toLat);
          const toLng = Number(leg.toLng);
          if (Number.isFinite(toLat) && Number.isFinite(toLng) && (toLat !== 0 || toLng !== 0)) {
            stopMarkers.push({
              lat: toLat,
              lng: toLng,
              name: `Get off ${leg.routeNumber} at ${leg.toName || "the stop"}`,
              type: "destination",
              details: `Last bus stop of the trip`,
            });
          }
        }
      } else if (leg.legType === "WALK" && idx > 0 && idx < plan.legs.length - 1) {
        // Transfer walking connection between buses
        const wFromLat = Number(leg.fromLat);
        const wFromLng = Number(leg.fromLng);
        const wToLat = Number(leg.toLat);
        const wToLng = Number(leg.toLng);

        if (
          Number.isFinite(wFromLat) && Number.isFinite(wFromLng) && (wFromLat !== 0 || wFromLng !== 0) &&
          Number.isFinite(wToLat) && Number.isFinite(wToLng) && (wToLat !== 0 || wToLng !== 0)
        ) {
          const transferPath = [
            { lat: wFromLat, lng: wFromLng },
            { lat: wToLat, lng: wToLng },
          ];
          segments.push({
            type: "WALK",
            path: transferPath,
            isTransferWalk: true,
            color: "#f59e0b",
          });
          allPoints.push(...transferPath);

          stopMarkers.push({
            lat: wFromLat,
            lng: wFromLng,
            name: `Transfer: ${leg.fromName || "Interchange"}`,
            type: "transfer",
            details: `Walk ~${leg.distanceMeters}m to board next bus`,
          });
        }
      }
    });

    // Construct backward-compatible direct route object for dev metrics panel if 0-transfer
    let directRoute = null;
    if (plan.transfers === 0 && plan.legs && plan.legs.length >= 2) {
      const tLeg = plan.legs.find((l) => l.legType === "TRANSIT");
      if (tLeg) {
        directRoute = {
          busId: tLeg.busId,
          routeNumber: tLeg.routeNumber,
          plateNumber: tLeg.plateNumber,
          originCity: plan.title,
          destinationCity: tLeg.toName,
          boardStopName: tLeg.fromName,
          boardStopLat: tLeg.fromLat,
          boardStopLng: tLeg.fromLng,
          pickupWalkMeters: plan.legs[0]?.distanceMeters || 0,
          pickupDistanceLevel: 0,
          pickupHex: "Direct",
          alightStopName: tLeg.toName,
          alightStopLat: tLeg.toLat,
          alightStopLng: tLeg.toLng,
          dropoffWalkMeters: plan.legs[plan.legs.length - 1]?.distanceMeters || 0,
          dropoffDistanceLevel: 0,
          dropoffHex: "Direct",
          totalWalkMeters: plan.totalWalkMeters,
          hasLiveBus: tLeg.hasLiveBus,
          boardPolylineIndex: tLeg.startPolylineIndex,
          alightPolylineIndex: tLeg.endPolylineIndex,
          totalPolylinePoints: 0,
        };
      }
    }

    const route = {
      id: plan.id,
      name: plan.title,
      color: plan.primaryColor || "#FF9F1C",
      path: allPoints,
      segments,
      ghostPaths: buildRouteSilhouettes(plan, busesById),
      stopMarkers,
      distanceMeters: null,
      durationMillis: null,
    };

    return { route, directRoute };
}
