// Name for a point picked on the map, looked up through our backend (never a third party directly
// from the browser); plain coordinates when that fails, so a pin always produces a usable location.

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
    console.warn("Reverse geocode failed:", err);
  }

  return { placeId: `pin-${Date.now()}`, placeName: pinnedLabel(lat, lng), cityName: "", latitude: lat, longitude: lng };
}

export function pinnedLabel(lat, lng) {
  return `Pinned (${Number(lat).toFixed(4)}, ${Number(lng).toFixed(4)})`;
}
