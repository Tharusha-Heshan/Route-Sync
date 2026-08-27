import React, { useEffect, useRef, useState } from "react";

export default function NominatimPlacePicker({
  value,
  onSelect,
  placeholder = "Search location...",
}) {
  const containerRef = useRef(null);
  const debounceRef = useRef(null);
  const requestIdRef = useRef(0);

  const [query, setQuery] = useState(value?.placeName || "");
  const [suggestions, setSuggestions] = useState([]);
  const [loading, setLoading] = useState(false);

  // Keep the text field synchronized with the selected value.
  useEffect(() => {
    setQuery(value?.placeName || "");
  }, [value]);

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

      const response = await fetch(
        `/api/locations/search?query=${encodeURIComponent(trimmedQuery)}`
      );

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
    <div
      ref={containerRef}
      style={{
        position: "relative",
        width: "100%",
      }}
    >
      <input
        type="text"
        value={query}
        onChange={handleChange}
        placeholder={placeholder}
        className="register-input-field"
        autoComplete="off"
      />

      {loading && (
        <div
          style={{
            position: "absolute",
            right: "12px",
            top: "50%",
            transform: "translateY(-50%)",
            fontSize: "0.7rem",
            color: "#64748b",
            pointerEvents: "none",
          }}
        >
          Searching...
        </div>
      )}

      {suggestions.length > 0 && (
        <div
          style={{
            position: "absolute",
            top: "calc(100% + 4px)",
            left: 0,
            right: 0,
            zIndex: 10000,
            maxHeight: "240px",
            overflowY: "auto",
            border: "1px solid rgba(255, 255, 255, 0.08)",
            borderRadius: "8px",
            background: "#0f172a",
            boxShadow: "0 12px 30px rgba(0, 0, 0, 0.35)",
          }}
        >
          {suggestions.map((location, index) => (
            <button
              key={`${location.placeId || "location"}-${index}`}
              type="button"
              onClick={() => handleSelect(location)}
              style={{
                display: "block",
                width: "100%",
                padding: "10px 12px",
                border: "none",
                borderBottom:
                  index < suggestions.length - 1
                    ? "1px solid rgba(255, 255, 255, 0.05)"
                    : "none",
                background: "transparent",
                color: "#e2e8f0",
                textAlign: "left",
                cursor: "pointer",
              }}
              onMouseEnter={(event) => {
                event.currentTarget.style.background =
                  "rgba(59, 130, 246, 0.08)";
              }}
              onMouseLeave={(event) => {
                event.currentTarget.style.background = "transparent";
              }}
            >
              <div
                style={{
                  fontSize: "0.82rem",
                  fontWeight: 600,
                  lineHeight: 1.3,
                }}
              >
                {location.placeName}
              </div>

              <div
                style={{
                  marginTop: "3px",
                  fontSize: "0.68rem",
                  color: "#64748b",
                }}
              >
                {Number(location.latitude).toFixed(5)},{" "}
                {Number(location.longitude).toFixed(5)}
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
