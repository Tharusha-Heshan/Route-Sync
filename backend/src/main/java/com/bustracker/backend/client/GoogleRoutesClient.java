package com.bustracker.backend.client;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Google Routes API v2 (computeRoutes) with the server key ({@code google.maps.api-key}).
 * Use a key restricted to the Routes API and the server's IP; browser keys (HTTP-referrer
 * restricted) are rejected by Google when called from a server.
 */
@Service
public class GoogleRoutesClient {

    private static final Logger log = LoggerFactory.getLogger(GoogleRoutesClient.class);
    private static final String ROUTES_API_URL = "https://routes.googleapis.com/directions/v2:computeRoutes";

    @Value("${google.maps.api-key:}")
    private String apiKey;

    private final ObjectMapper objectMapper = new ObjectMapper();
    private final HttpClient httpClient = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(10))
            .build();

    public record LatLngPoint(double latitude, double longitude) {}

    /** A road route: Google encoded polyline, length and typical (traffic-unaware) duration. */
    public record RoadRoute(String encodedPolyline, int distanceMeters, Integer durationSeconds) {}

    public boolean isConfigured() {
        return apiKey != null && !apiKey.trim().isEmpty();
    }

    /** Road route through the stops (intermediates are pass-through points), or null if unavailable. */
    public RoadRoute computeRoute(LatLngPoint origin, List<LatLngPoint> intermediates, LatLngPoint destination) {
        Map<String, Object> body = baseRequest(origin, destination);
        if (intermediates != null && !intermediates.isEmpty()) {
            body.put("intermediates", intermediates.stream().map(pt -> Map.of(
                    "via", true,
                    "location", Map.of("latLng", latLng(pt))
            )).toList());
        }
        body.put("routingPreference", "TRAFFIC_UNAWARE");
        body.put("polylineQuality", "HIGH_QUALITY");
        body.put("polylineEncoding", "ENCODED_POLYLINE");

        JsonNode route = post(body, "routes.polyline.encodedPolyline,routes.distanceMeters,routes.duration");
        if (route == null) return null;
        String encoded = route.path("polyline").path("encodedPolyline").asText("");
        if (encoded.isBlank()) return null;
        return new RoadRoute(encoded, route.path("distanceMeters").asInt(0), parseSeconds(route.path("duration").asText("")));
    }

    /** Kept for callers that only need the polyline. */
    public String computeEncodedRoadPolyline(LatLngPoint origin, List<LatLngPoint> intermediates, LatLngPoint destination) {
        RoadRoute route = computeRoute(origin, intermediates, destination);
        return route != null ? route.encodedPolyline() : null;
    }

    /** Driving time with current traffic between two points, in seconds, or null if unavailable. */
    public Integer computeTrafficDurationSeconds(LatLngPoint origin, LatLngPoint destination) {
        Map<String, Object> body = baseRequest(origin, destination);
        body.put("routingPreference", "TRAFFIC_AWARE");
        JsonNode route = post(body, "routes.duration");
        return route == null ? null : parseSeconds(route.path("duration").asText(""));
    }

    private Map<String, Object> baseRequest(LatLngPoint origin, LatLngPoint destination) {
        Map<String, Object> body = new HashMap<>();
        body.put("origin", Map.of("location", Map.of("latLng", latLng(origin))));
        body.put("destination", Map.of("location", Map.of("latLng", latLng(destination))));
        body.put("travelMode", "DRIVE");
        return body;
    }

    private static Map<String, Object> latLng(LatLngPoint pt) {
        return Map.of("latitude", pt.latitude(), "longitude", pt.longitude());
    }

    /** Sends a computeRoutes request and returns the first route, or null. */
    private JsonNode post(Map<String, Object> body, String fieldMask) {
        if (!isConfigured()) {
            log.debug("No google.maps.api-key configured; skipping Google Routes call");
            return null;
        }
        try {
            HttpRequest request = HttpRequest.newBuilder()
                    .uri(URI.create(ROUTES_API_URL))
                    .timeout(Duration.ofSeconds(15))
                    .header("Content-Type", "application/json")
                    .header("X-Goog-Api-Key", apiKey.trim())
                    .header("X-Goog-FieldMask", fieldMask)
                    .POST(HttpRequest.BodyPublishers.ofString(objectMapper.writeValueAsString(body)))
                    .build();

            HttpResponse<String> response = httpClient.send(request, HttpResponse.BodyHandlers.ofString());
            if (response.statusCode() != 200) {
                log.warn("Google Routes API error (HTTP {}): {}", response.statusCode(), response.body());
                return null;
            }
            JsonNode routes = objectMapper.readTree(response.body()).path("routes");
            return routes.isArray() && !routes.isEmpty() ? routes.get(0) : null;
        } catch (Exception e) {
            log.warn("Google Routes API call failed: {}", e.getMessage());
            return null;
        }
    }

    /** Google durations look like "1234s". */
    private static Integer parseSeconds(String duration) {
        if (duration == null || !duration.endsWith("s")) return null;
        try {
            return (int) Math.round(Double.parseDouble(duration.substring(0, duration.length() - 1)));
        } catch (NumberFormatException e) {
            return null;
        }
    }
}
