import { useMemo, useState } from "react";
import { haversineDistanceMeters } from "@/features/passenger/lib/busProgress";

/** The passenger's own stop in Find a bus: typed, pinned, or from the device location. */
export function usePassengerLocation() {
  const [passengerLocation, setPassengerLocation] = useState(null);
  const [passengerLocationLoading, setPassengerLocationLoading] = useState(false);
  const [passengerLocationError, setPassengerLocationError] = useState(null);

  // Passenger Current Location Handlers
  const handleUsePassengerCurrentLocation = () => {
    if (!navigator.geolocation) {
      setPassengerLocationError("This browser cannot share your location. Search for a place instead");
      return;
    }
    setPassengerLocationLoading(true);
    setPassengerLocationError(null);

    navigator.geolocation.getCurrentPosition(
      (position) => {
        setPassengerLocation({
          placeId: "",
          placeName: "Current location",
          cityName: "",
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
        });
        setPassengerLocationLoading(false);
      },
      (error) => {
        console.error("Failed to get passenger location:", error);
        setPassengerLocationLoading(false);
        setPassengerLocationError("Location access was blocked. Allow it in your browser or search for a place");
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 }
    );
  };

  const handleClearPassengerLocation = () => {
    setPassengerLocation(null);
    setPassengerLocationError(null);
  };

  return {
    passengerLocation,
    setPassengerLocation,
    passengerLocationLoading,
    passengerLocationError,
    setPassengerLocationError,
    handleUsePassengerCurrentLocation,
    handleClearPassengerLocation,
  };
}

const ROUTE_PROXIMITY_LIMIT = 1000;
const NO_PROXIMITY = { distance: null, warning: null, debugConnection: null };

/**
 * How far the passenger's stop is from the opened route: the distance, a warning when the bus
 * does not pass within 1 km, and the dev overlay line to the nearest route point.
 */
export function usePassengerRouteProximity(passengerLocation, selectedRoute) {
  return useMemo(() => {
    if (!passengerLocation || !selectedRoute?.path) return NO_PROXIMITY;

    const passengerLat = Number(passengerLocation.latitude);
    const passengerLng = Number(passengerLocation.longitude);
    if (!Number.isFinite(passengerLat) || !Number.isFinite(passengerLng)) return NO_PROXIMITY;

    const routePath = selectedRoute.path;
    if (!Array.isArray(routePath) || routePath.length < 2) return NO_PROXIMITY;

    let nearestDistance = Infinity;
    let nearestRoutePoint = null;

    for (const point of routePath) {
      const routeLat = Number(point.latitude);
      const routeLng = Number(point.longitude);
      if (!Number.isFinite(routeLat) || !Number.isFinite(routeLng)) continue;

      const distance = haversineDistanceMeters(passengerLat, passengerLng, routeLat, routeLng);
      if (distance < nearestDistance) {
        nearestDistance = distance;
        nearestRoutePoint = { latitude: routeLat, longitude: routeLng };
      }
    }

    if (!Number.isFinite(nearestDistance)) return NO_PROXIMITY;

    return {
      distance: nearestDistance,
      warning: nearestDistance > ROUTE_PROXIMITY_LIMIT ? "This bus does not pass your location." : null,
      debugConnection: {
        passenger: { latitude: passengerLat, longitude: passengerLng },
        nearestRoutePoint,
      },
    };
  }, [passengerLocation, selectedRoute]);
}
