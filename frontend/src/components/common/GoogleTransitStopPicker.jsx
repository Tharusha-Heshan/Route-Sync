import React, { useEffect, useRef } from "react";
import { loadGoogleMaps } from "../../lib/loadGoogleMaps";

export default function GoogleTransitStopPicker({
  value,
  onSelect,
  placeholder = "Search bus stop or station...",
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

        /*
         * Restrict the autocomplete to Sri Lanka
         * and transit-related places.
         */
        const picker = new PlaceAutocompleteElement({
          includedRegionCodes: ["lk"],

          includedPrimaryTypes: [
            "bus_station",
            "bus_stop",
            "transit_station",
            "transit_stop",
          ],
        });

        picker.placeholder = placeholder;

        /*
         * Google autocomplete error.
         */
        picker.addEventListener("gmp-error", (event) => {
          console.error("Google Transit Stop Autocomplete error:", event);
        });

        /*
         * User selected a prediction.
         */
        picker.addEventListener("gmp-select", async (event) => {
          try {
            if (!event.placePrediction) {
              return;
            }

            const place = event.placePrediction.toPlace();

            /*
             * Get only the information needed by
             * the bus registration system.
             */
            await place.fetchFields({
              fields: [
                "id",
                "displayName",
                "formattedAddress",
                "location",
                "types",
                "addressComponents",
              ],
            });

            if (!place.location) {
              console.warn("Selected transit place has no coordinates.");
              return;
            }

            /*
             * Try to extract the city/locality.
             */
            let cityName = "";

            if (Array.isArray(place.addressComponents)) {
              const cityComponent = place.addressComponents.find(
                (component) =>
                  component.types?.includes("locality") ||
                  component.types?.includes("postal_town") ||
                  component.types?.includes("administrative_area_level_2")
              );

              if (cityComponent) {
                cityName =
                  cityComponent.longText || cityComponent.shortText || "";
              }
            }

            const location = {
              placeId: place.id || "",

              placeName: place.displayName || "",

              formattedAddress: place.formattedAddress || "",

              cityName,

              latitude: place.location.lat(),

              longitude: place.location.lng(),

              types: place.types || [],
            };

            console.log("Google transit stop selected:", location);

            onSelect(location);
          } catch (error) {
            console.error("Failed to fetch selected transit stop:", error);
          }
        });

        /*
         * Mount the Google autocomplete element.
         */
        containerRef.current.innerHTML = "";

        containerRef.current.appendChild(picker);

        pickerRef.current = picker;

        /*
         * Restore an existing selected location.
         */
        if (value?.placeName) {
          picker.value = value.placeName;
        }
      } catch (error) {
        console.error(
          "Failed to initialize Google Transit Stop Picker:",
          error
        );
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
    <div
      ref={containerRef}
      className="google-transit-stop-picker"
      style={{
        position: "relative",
        width: "100%",
        zIndex: 5000,
      }}
    />
  );
}
