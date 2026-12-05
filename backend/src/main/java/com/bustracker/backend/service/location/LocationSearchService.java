package com.bustracker.backend.service.location;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Service;

import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * Place search and names for map pins, from OpenStreetMap Nominatim. Search answers are cached in Redis and shared
 * by every backend instance, as Nominatim's usage policy asks (max 1 request/second, cache results), so a common
 * search costs one Nominatim call however many people type it. Pin names are not cached: pins are precise and
 * rarely repeat.
 */
@Service
public class LocationSearchService {

    private static final Duration SEARCH_TTL = Duration.ofDays(1);
    private static final int MAX_QUERY_LENGTH = 100;

    private static final String NOMINATIM_URL =
            "https://nominatim.openstreetmap.org/search";

    private static final String NOMINATIM_REVERSE_URL =
            "https://nominatim.openstreetmap.org/reverse";

    private static final String USER_AGENT =
            "RouteSync/1.0 (bus tracking application)";

    private final ObjectMapper objectMapper;
    private final StringRedisTemplate redis;
    private final HttpClient httpClient;

    public LocationSearchService(ObjectMapper objectMapper, StringRedisTemplate redis) {
        this.objectMapper = objectMapper;
        this.redis = redis;

        this.httpClient = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(5))
                .build();
    }

    public List<Map<String, Object>> searchLocations(String query) {
        String q = query == null ? "" : query.trim().replaceAll("\s+", " ");
        if (q.length() < 2) {
            return Collections.emptyList();
        }
        if (q.length() > MAX_QUERY_LENGTH) q = q.substring(0, MAX_QUERY_LENGTH);

        // v2: short placeName + secondaryText (older entries held the whole address as the name)
        String key = "places:search:v2:" + q.toLowerCase(Locale.ROOT);
        List<Map<String, Object>> cached = readCache(key, new TypeReference<>() {});
        if (cached != null) return cached;

        List<Map<String, Object>> results = fetchSearch(q);
        if (!results.isEmpty()) writeCache(key, results, SEARCH_TTL);
        return results;
    }

    private List<Map<String, Object>> fetchSearch(String query) {
        try {
            String encodedQuery = URLEncoder.encode(
                    query,
                    StandardCharsets.UTF_8
            );

            String url =
                    NOMINATIM_URL
                            + "?q=" + encodedQuery
                            + "&format=jsonv2"
                            + "&addressdetails=1"
                            + "&limit=8"
                            + "&countrycodes=lk";

            HttpRequest request = HttpRequest.newBuilder()
                    .uri(URI.create(url))
                    .header("User-Agent", USER_AGENT)
                    .header(
                            "Accept",
                            "application/json"
                    )
                    .timeout(Duration.ofSeconds(8))
                    .GET()
                    .build();

            HttpResponse<String> response =
                    httpClient.send(
                            request,
                            HttpResponse.BodyHandlers.ofString()
                    );

            if (response.statusCode() != 200) {
                System.err.println(
                        "Nominatim returned status "
                                + response.statusCode()
                                + ": "
                                + response.body()
                );

                return Collections.emptyList();
            }

            JsonNode root =
                    objectMapper.readTree(response.body());

            if (!root.isArray()) {
                return Collections.emptyList();
            }

            List<Map<String, Object>> results =
                    new ArrayList<>();

            for (JsonNode place : root) {

                // A short name to show and store ("Kandy Clock Tower"); the rest of the address goes on a second line.
                String displayName =
                        place.path("display_name")
                                .asText("");
                String placeName = place.path("name").asText("").trim();
                if (placeName.isEmpty()) {
                    placeName = displayName.contains(",") ? displayName.substring(0, displayName.indexOf(',')).trim() : displayName;
                }
                String secondaryText = addressContext(displayName, placeName);

                String placeId =
                        place.path("place_id")
                                .asText("");

                double latitude =
                        place.path("lat")
                                .asDouble();

                double longitude =
                        place.path("lon")
                                .asDouble();

                String cityName =
                        extractCityName(
                                place.path("address")
                        );

                Map<String, Object> location =
                        new HashMap<>();

                location.put(
                        "placeId",
                        placeId
                );

                location.put(
                        "placeName",
                        placeName
                );

                location.put(
                        "secondaryText",
                        secondaryText
                );

                location.put(
                        "cityName",
                        cityName
                );

                location.put(
                        "latitude",
                        latitude
                );

                location.put(
                        "longitude",
                        longitude
                );

                results.add(location);
            }

            return results;

        } catch (Exception e) {

            System.err.println(
                    "Nominatim search failed: "
                            + e.getMessage()
            );

            return Collections.emptyList();
        }
    }

    public Map<String, Object> reverseGeocode(double latitude, double longitude) {
        Map<String, Object> location = fetchReverse(latitude, longitude);
        if (location != null) {
            return location;
        }

        // Fallback placeholder
        Map<String, Object> fallback = new HashMap<>();
        fallback.put("placeId", "pin-" + System.currentTimeMillis());
        fallback.put("placeName", String.format(java.util.Locale.US, "Pinned Location (%.4f, %.4f)", latitude, longitude));
        fallback.put("cityName", "");
        fallback.put("latitude", latitude);
        fallback.put("longitude", longitude);
        return fallback;
    }

    /** Nominatim's answer for a point, or null when it has none. */
    private Map<String, Object> fetchReverse(double latitude, double longitude) {
        try {
            String url = NOMINATIM_REVERSE_URL
                    + "?lat=" + latitude
                    + "&lon=" + longitude
                    + "&format=jsonv2"
                    + "&addressdetails=1";

            HttpRequest request = HttpRequest.newBuilder()
                    .uri(URI.create(url))
                    .header("User-Agent", USER_AGENT)
                    .header("Accept", "application/json")
                    .timeout(Duration.ofSeconds(6))
                    .GET()
                    .build();

            HttpResponse<String> response = httpClient.send(request, HttpResponse.BodyHandlers.ofString());

            if (response.statusCode() == 200) {
                JsonNode root = objectMapper.readTree(response.body());
                if (root != null && !root.isMissingNode()) {
                    String placeName = root.path("display_name").asText("");
                    String placeId = root.path("place_id").asText("");
                    String cityName = extractCityName(root.path("address"));

                    // Extract simplified place name: first two comma segments (e.g. "Maharagama Clock Tower, High Level Road")
                    String simplifiedName = placeName;
                    if (placeName.contains(",")) {
                        String[] parts = placeName.split(",");
                        if (parts.length >= 2) {
                            simplifiedName = parts[0].trim() + ", " + parts[1].trim();
                        } else if (parts.length == 1) {
                            simplifiedName = parts[0].trim();
                        }
                    }

                    Map<String, Object> location = new HashMap<>();
                    location.put("placeId", placeId.isBlank() ? "pin-" + System.currentTimeMillis() : placeId);
                    location.put("placeName", simplifiedName.isBlank() ? String.format(java.util.Locale.US, "Location (%.4f, %.4f)", latitude, longitude) : simplifiedName);
                    location.put("cityName", cityName);
                    location.put("latitude", latitude);
                    location.put("longitude", longitude);
                    return location;
                }
            }
        } catch (Exception e) {
            System.err.println("Nominatim reverse geocode failed: " + e.getMessage());
        }
        return null;
    }

    /**
     * "Kandy Clock Tower, Sri Dalada Veediya, Kandy, Kandy District, Central Province, 20000, Sri Lanka" ->
     * "Sri Dalada Veediya, Kandy, Kandy District": the address after the name, without postcode and country.
     */
    static String addressContext(String displayName, String placeName) {
        List<String> parts = new ArrayList<>();
        for (String part : displayName.split(",")) {
            String p = part.trim();
            if (p.isEmpty() || p.equalsIgnoreCase(placeName) || p.equalsIgnoreCase("Sri Lanka") || p.matches("[0-9]{4,6}")) continue;
            if (!parts.contains(p)) parts.add(p);
        }
        return String.join(", ", parts.subList(0, Math.min(3, parts.size())));
    }

    private <T> T readCache(String key, TypeReference<T> type) {
        try {
            String json = redis.opsForValue().get(key);
            return json == null ? null : objectMapper.readValue(json, type);
        } catch (Exception e) {
            System.err.println("Place cache read failed for " + key + ": " + e.getMessage());
            return null;
        }
    }

    private void writeCache(String key, Object value, Duration ttl) {
        try {
            redis.opsForValue().set(key, objectMapper.writeValueAsString(value), ttl);
        } catch (Exception e) {
            System.err.println("Place cache write failed for " + key + ": " + e.getMessage());
        }
    }

    private String extractCityName(
            JsonNode address
    ) {

        if (address == null || address.isMissingNode()) {
            return "";
        }

        /*
         * Nominatim may represent the city using
         * different address fields.
         *
         * We check the most common ones in order.
         */
        String[] possibleFields = {
                "city",
                "town",
                "municipality",
                "village",
                "suburb"
        };

        for (String field : possibleFields) {

            String value =
                    address.path(field)
                            .asText("");

            if (!value.isBlank()) {
                return value;
            }
        }

        return "";
    }
}