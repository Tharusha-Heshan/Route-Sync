import { useMemo } from "react";
import { useTrafficEta } from "@/features/passenger/hooks/useTrafficEta";
import { getBusProgress, withTrafficEta } from "@/features/passenger/lib/busProgress";

/**
 * The opened bus in Find a bus: its live copy (when it shares GPS) and where it is relative to
 * the passenger's stop, refined with a Google traffic ETA while it is on its way.
 */
export function useOpenedBusProgress({ selectedBus, buses, passengerLocation }) {
  // 9. Live Selected Bus Identification & Proximity Check
  const liveSelectedBus = selectedBus
    ? buses.find(
        (bus) =>
          bus.id === selectedBus.id &&
          bus.active !== false &&
          Number.isFinite(Number(bus.latitude)) &&
          Number.isFinite(Number(bus.longitude)) &&
          !(Number(bus.latitude) === 0 && Number(bus.longitude) === 0)
      ) || null
    : null;

  // 10. Where the opened bus is relative to the passenger's stop (computed locally along the route)
  const selectedBusProgress = useMemo(() => {
    if (!selectedBus) return getBusProgress(null, null);
    const merged = liveSelectedBus
      ? {
          ...selectedBus,
          ...liveSelectedBus,
          isLive: true,
          routePolyline: liveSelectedBus.routePolyline || selectedBus.routePolyline,
          noStopRanges: selectedBus.noStopRanges,
          noStopPathPoints: selectedBus.noStopPathPoints,
        }
      : { ...selectedBus, isLive: false };
    return getBusProgress(merged, passengerLocation);
  }, [selectedBus, liveSelectedBus, passengerLocation]);

  // 11. Traffic-aware ETA from Google for the opened bus while it is still on its way.
  // Distance-based progress stays the source of truth for passed / arriving.
  const stopPoint = selectedBusProgress.stopPoint;
  const trafficKey =
    selectedBus && stopPoint ? `${selectedBus.id}|${stopPoint.latitude},${stopPoint.longitude}` : "";
  const isOnItsWay = selectedBusProgress.status === "approaching" || selectedBusProgress.status === "soon";

  const trafficEta = useTrafficEta({
    key: trafficKey,
    liveBus: liveSelectedBus,
    stopPoint,
    remainingMeters: selectedBusProgress.remainingMeters,
    enabled: isOnItsWay && Boolean(liveSelectedBus),
  });

  const openedBusProgress = useMemo(
    () => (trafficEta ? withTrafficEta(selectedBusProgress, trafficEta) : selectedBusProgress),
    [selectedBusProgress, trafficEta]
  );

  return { liveSelectedBus, openedBusProgress };
}
