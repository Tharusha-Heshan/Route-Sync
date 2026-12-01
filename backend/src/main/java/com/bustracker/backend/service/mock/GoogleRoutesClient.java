package com.bustracker.backend.service.mock;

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

    /**
     * Compute road route polyline from Google Routes API v2.
     * Returns Google's encodedPolyline string.
     */
    public String computeEncodedRoadPolyline(LatLngPoint origin, List<LatLngPoint> intermediates, LatLngPoint destination) {
        if (apiKey == null || apiKey.trim().isEmpty()) {
            log.warn("No google.maps.api-key configured. Cannot call Google Routes API.");
            return null;
        }

        try {
            Map<String, Object> requestBody = new HashMap<>();

            requestBody.put("origin", Map.of(
                    "location", Map.of("latLng", Map.of(
                            "latitude", origin.latitude(),
                            "longitude", origin.longitude()
                    ))
            ));

            requestBody.put("destination", Map.of(
                    "location", Map.of("latLng", Map.of(
                            "latitude", destination.latitude(),
                            "longitude", destination.longitude()
                    ))
            ));

            if (intermediates != null && !intermediates.isEmpty()) {
                var intermediatesList = intermediates.stream().map(pt -> Map.of(
                        "via", true,
                        "location", Map.of("latLng", Map.of(
                                "latitude", pt.latitude(),
                                "longitude", pt.longitude()
                        ))
                )).toList();
                requestBody.put("intermediates", intermediatesList);
            }

            requestBody.put("travelMode", "DRIVING");
            requestBody.put("routingPreference", "TRAFFIC_UNAWARE");
            requestBody.put("polylineQuality", "HIGH_QUALITY");
            requestBody.put("polylineEncoding", "ENCODED_POLYLINE");

            String jsonPayload = objectMapper.writeValueAsString(requestBody);

            HttpRequest request = HttpRequest.newBuilder()
                    .uri(URI.create(ROUTES_API_URL))
                    .timeout(Duration.ofSeconds(15))
                    .header("Content-Type", "application/json")
                    .header("X-Goog-Api-Key", apiKey.trim())
                    .header("X-Goog-FieldMask", "routes.polyline.encodedPolyline,routes.distanceMeters,routes.duration")
                    .header("Referer", "http://localhost:5173/")
                    .header("Origin", "http://localhost:5173")
                    .POST(HttpRequest.BodyPublishers.ofString(jsonPayload))
                    .build();

            HttpResponse<String> response = httpClient.send(request, HttpResponse.BodyHandlers.ofString());

            if (response.statusCode() == 200) {
                JsonNode root = objectMapper.readTree(response.body());
                JsonNode routes = root.path("routes");
                if (routes.isArray() && !routes.isEmpty()) {
                    String encoded = routes.get(0).path("polyline").path("encodedPolyline").asText();
                    if (encoded != null && !encoded.trim().isEmpty()) {
                        int distanceMeters = routes.get(0).path("distanceMeters").asInt(0);
                        String duration = routes.get(0).path("duration").asText("");
                        log.info("Google Routes API success: {} meters, duration: {}", distanceMeters, duration);
                        return encoded;
                    }
                }
            } else {
                log.error("Google Routes API error (HTTP {}): {}", response.statusCode(), response.body());
            }

        } catch (Exception e) {
            log.error("Failed to compute road polyline from Google Routes API: {}", e.getMessage(), e);
        }
        return null;
    }
}
