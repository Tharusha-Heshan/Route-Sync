import React, { useEffect, useRef, useState } from "react";
import { MapPin } from "lucide-react";
import { searchLocations as fetchLocationResults } from "@/api/locations";

export default function NominatimPlacePicker({
  value,
  onSelect,
  placeholder = "Search a place",
  icon: Icon = null,
  ariaLabel,
}) {
  const containerRef = useRef(null);
  const debounceRef = useRef(null);
  const requestIdRef = useRef(0);

  const [query, setQuery] = useState(value?.placeName || "");
  const [suggestions, setSuggestions] = useState([]);
  const [loading, setLoading] = useState(false);

  // Keep the text field synchronized with the selected value.
  const [shownValue, setShownValue] = useState(value);
  if (value !== shownValue) {
    setShownValue(value);
    setQuery(value?.placeName || "");
  }

  // Clear pending debounce when component unmounts.
  useEffect(() => {
    return () => {
      if (debounceRef.current) {
        clearTimeout(debounceRef.current);
      }
    };
  }, []);

  const searchLocations = async (searchText) => {
    const trimmedQuery = searchText.trim();

    if (trimmedQuery.length < 2) {
      setSuggestions([]);
      setLoading(false);
      return;
    }

    const requestId = ++requestIdRef.current;

    try {
      setLoading(true);

      const response = await fetchLocationResults(trimmedQuery);

      if (!response.ok) {
        throw new Error(
          `Location search failed with status ${response.status}`
        );
      }

      const results = await response.json();

      // Ignore results from an older request.
      if (requestId !== requestIdRef.current) {
        return;
      }

      setSuggestions(Array.isArray(results) ? results : []);
    } catch (error) {
      console.error("Nominatim location search failed:", error);

      if (requestId === requestIdRef.current) {
        setSuggestions([]);
      }
    } finally {
      if (requestId === requestIdRef.current) {
        setLoading(false);
      }
    }
  };

  const handleChange = (event) => {
    const newValue = event.target.value;

    setQuery(newValue);

    if (debounceRef.current) {
      clearTimeout(debounceRef.current);
    }

    if (newValue.trim().length < 2) {
      setSuggestions([]);
      setLoading(false);
      return;
    }

    debounceRef.current = setTimeout(() => {
      searchLocations(newValue);
    }, 500);
  };

  const handleSelect = (location) => {
    const latitude = Number(location.latitude);
    const longitude = Number(location.longitude);

    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
      console.warn("Invalid coordinates returned by Nominatim:", location);
      return;
    }

    setQuery(location.placeName || "");
    setSuggestions([]);
    setLoading(false);

    onSelect({
      placeId: location.placeId || "",
      placeName: location.placeName || "",
      cityName: location.cityName || "",
      latitude,
      longitude,
    });
  };

  return (
    <div ref={containerRef} className="ui-input-group" style={{ width: "100%" }}>
      {Icon && <Icon size={16} strokeWidth={1.5} />}
      <input
        type="text"
        value={query}
        onChange={handleChange}
        placeholder={placeholder}
        className="ui-input"
        autoComplete="off"
        aria-label={ariaLabel || placeholder}
        style={Icon ? undefined : { paddingLeft: 12 }}
      />

      {loading && <span className="ui-input-status">Searching</span>}

      {suggestions.length > 0 && (
        <div className="ui-menu" role="listbox">
          {suggestions.map((location, index) => (
            <button
              key={`${location.placeId || "location"}-${index}`}
              type="button"
              role="option"
              onClick={() => handleSelect(location)}
              className="ui-menu-item"
            >
              <MapPin size={16} strokeWidth={1.5} />
              <span className="ui-menu-item-text">
                <span>{location.placeName}</span>
                {(location.secondaryText || (location.cityName !== location.placeName && location.cityName)) && (
                  <span className="ui-menu-item-meta">{location.secondaryText || location.cityName}</span>
                )}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
