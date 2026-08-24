import { setOptions, importLibrary } from "@googlemaps/js-api-loader";

const GOOGLE_MAPS_API_KEY =
  import.meta.env.VITE_GOOGLE_MAPS_API_KEY ||
  "REMOVED";

let initialized = false;
let mapsPromise = null;

export function loadGoogleMaps() {
  if (!GOOGLE_MAPS_API_KEY) {
    return Promise.reject(
      new Error("VITE_GOOGLE_MAPS_API_KEY is not configured.")
    );
  }

  if (!initialized) {
    setOptions({
      key: GOOGLE_MAPS_API_KEY,
      v: "weekly",
    });

    initialized = true;
  }

  if (!mapsPromise) {
    mapsPromise = importLibrary("maps")
      .then(() => window.google.maps)
      .catch((error) => {
        mapsPromise = null;
        throw error;
      });
  }

  return mapsPromise;
}
