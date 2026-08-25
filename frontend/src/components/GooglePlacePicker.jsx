import React, { useEffect, useRef } from "react";
import { loadGoogleMaps } from "../lib/loadGoogleMaps";

export default function GooglePlacePicker({
  value,
  onSelect,
  placeholder = "Search exact location...",
}) {
  const containerRef = useRef(null);
  const pickerRef = useRef(null);

  useEffect(() => {
    let mounted = true;

    async function initializePicker() {
      try {
        const googleMaps = await loadGoogleMaps();

        if (!mounted || !containerRef.current) {
          return;
        }

        const { PlaceAutocompleteElement } = await googleMaps.importLibrary(
          "places"
        );

        const picker = new PlaceAutocompleteElement({
          includedRegionCodes: ["lk"],
        });

        picker.placeholder = placeholder;

        /*
         * Fires when Google returns an error while
         * requesting autocomplete predictions.
         */
        picker.addEventListener("gmp-error", (event) => {
          console.error("Google Places Autocomplete error:", event);
        });

        /*
         * Fires when the user selects a prediction.
         */
        picker.addEventListener("gmp-select", async (event) => {
          try {
            const place = event.placePrediction.toPlace();

            await place.fetchFields({
              fields: ["id", "displayName", "formattedAddress", "location"],
            });

            if (!place.location) {
              console.warn("Selected place has no location.");
              return;
            }

            const location = {
              placeId: place.id || "",
              placeName: place.displayName || "",
              formattedAddress: place.formattedAddress || "",
              latitude: place.location.lat(),
              longitude: place.location.lng(),
            };

            console.log("Google place selected:", location);

            onSelect(location);
          } catch (error) {
            console.error("Failed to fetch selected place:", error);
          }
        });

        containerRef.current.innerHTML = "";
        containerRef.current.appendChild(picker);

        pickerRef.current = picker;

        if (value?.placeName) {
          picker.value = value.placeName;
        }
      } catch (error) {
        console.error("Failed to initialize Google Place Autocomplete:", error);
      }
    }

    initializePicker();

    return () => {
      mounted = false;

      if (containerRef.current) {
        containerRef.current.innerHTML = "";
      }

      pickerRef.current = null;
    };
  }, []);

  return (
    <div className="google-place-picker-wrapper">
      <div ref={containerRef} className="google-place-picker" />
    </div>
  );
}
