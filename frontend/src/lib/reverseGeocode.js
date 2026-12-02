// Name for a point picked on the map: backend lookup first, public Nominatim as a fallback,
// and plain coordinates when both fail, so a pin always produces a usable location.

import { reverseLocation } from "@/api/locations";

export async function reverseGeocode(lat, lng) {
  try {
    const resp = await reverseLocation(lat, lng);
    if (resp.ok) {
      const data = await resp.json();
      if (data && data.placeName) {
        return { ...data, latitude: lat, longitude: lng };
      }
    }
  } catch (err) {
    console.warn("Backend reverse geocode failed, trying OSM fallback:", err);
  }

  try {
    const resp = await fetch(
      `https://nominatim.openstreetmap.org/reverse?lat=${lat}&lon=${lng}&format=jsonv2&addressdetails=1`
    );
    if (resp.ok) {
      const data = await resp.json();
      let name = data.display_name || "";
      if (name.includes(",")) {
        name = name
          .split(",")
          .slice(0, 2)
          .map((p) => p.trim())
          .join(", ");
      }
      return {
        placeId: `pin-${Date.now()}`,
        placeName: name || pinnedLabel(lat, lng),
        cityName: data.address?.city || data.address?.town || data.address?.suburb || data.address?.village || data.address?.neighbourhood || "",
        latitude: lat,
        longitude: lng,
      };
    }
  } catch (osmErr) {
    console.warn("OSM reverse geocode failed:", osmErr);
  }

  return { placeId: `pin-${Date.now()}`, placeName: pinnedLabel(lat, lng), cityName: "", latitude: lat, longitude: lng };
}

export function pinnedLabel(lat, lng) {
  return `Pinned (${Number(lat).toFixed(4)}, ${Number(lng).toFixed(4)})`;
}
