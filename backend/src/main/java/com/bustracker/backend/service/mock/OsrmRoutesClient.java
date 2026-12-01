package com.bustracker.backend.service.mock;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.List;
import java.util.StringJoiner;

/**
 * Fetches real road-following polylines from the public OSRM (Open Source Routing Machine) API.
 *
 * OSRM is completely free, requires no API key, and uses OpenStreetMap road data.
 * It returns routes with high detail (~200-500 points for urban routes) that follow actual roads.
 *
 * Endpoint: https://router.project-osrm.org/route/v1/driving/{coordinates}
 * Returns geometry in Google Encoded Polyline format (overview=full, geometries=polyline).
 *
 * This is used by MockBusSeeder to give mock buses realistic road-following paths.
 */
@Service
public class OsrmRoutesClient {

    private static final Logger log = LoggerFactory.getLogger(OsrmRoutesClient.class);

    // Public OSRM demo server — no API key needed. For production, self-host OSRM.
    private static final String OSRM_BASE_URL = "https://router.project-osrm.org/route/v1/driving/";

    private final ObjectMapper objectMapper = new ObjectMapper();
    private final HttpClient httpClient = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(15))
            .followRedirects(HttpClient.Redirect.NORMAL)
            .build();

    public record LatLngPoint(double latitude, double longitude) {}

    /**
     * Compute a road-following encoded polyline from OSRM.
     *
     * @param origin        starting point
     * @param intermediates via-waypoints (pass-through points)
     * @param destination   ending point
     * @return Google Encoded Polyline string with 1e-5 precision, or null if the call fails
     */
    public String computeEncodedRoadPolyline(LatLngPoint origin, List<LatLngPoint> intermediates, LatLngPoint destination) {
        try {
            // OSRM coordinate format: {lng},{lat};{lng},{lat};...
            // Note: OSRM uses longitude first, then latitude (GeoJSON convention)
            StringJoiner coords = new StringJoiner(";");
            coords.add(origin.longitude() + "," + origin.latitude());
            if (intermediates != null) {
                for (LatLngPoint pt : intermediates) {
                    coords.add(pt.longitude() + "," + pt.latitude());
                }
            }
            coords.add(destination.longitude() + "," + destination.latitude());

            // overview=full  -> complete route geometry (not simplified to bounding box)
            // geometries=polyline -> Google Encoded Polyline format (1e-5 precision, compatible with our decoder)
            // steps=false    -> we only need the overview geometry, not turn-by-turn steps
            String url = OSRM_BASE_URL + coords + "?overview=full&geometries=polyline&steps=false";

            int totalWaypoints = 2 + (intermediates != null ? intermediates.size() : 0);
            log.info("[OSRM] Requesting road route with {} waypoints...", totalWaypoints);

            HttpRequest request = HttpRequest.newBuilder()
                    .uri(URI.create(url))
                    .timeout(Duration.ofSeconds(20))
                    .header("User-Agent", "BusTracker-MockSeeder/1.0 (contact@bustracker.dev)")
                    .GET()
                    .build();

            HttpResponse<String> response = httpClient.send(request, HttpResponse.BodyHandlers.ofString());

            if (response.statusCode() != 200) {
                log.error("[OSRM] HTTP {} error: {}", response.statusCode(), response.body());
                return null;
            }

            JsonNode root = objectMapper.readTree(response.body());
            String code = root.path("code").asText("");
            if (!"Ok".equals(code)) {
                log.error("[OSRM] API returned non-Ok code: '{}'. Message: '{}'",
                        code, root.path("message").asText(""));
                return null;
            }

            JsonNode routes = root.path("routes");
            if (!routes.isArray() || routes.isEmpty()) {
                log.error("[OSRM] No routes in response.");
                return null;
            }

            String encodedGeometry = routes.get(0).path("geometry").asText("");
            if (encodedGeometry.isEmpty()) {
                log.error("[OSRM] Empty geometry in response.");
                return null;
            }

            double distanceMeters = routes.get(0).path("distance").asDouble(0);
            double durationSeconds = routes.get(0).path("duration").asDouble(0);
            log.info("[OSRM] Success! Road route: {:.1f} km, ~{:.0f} min. Encoded polyline: {} chars.",
                    distanceMeters / 1000.0,
                    durationSeconds / 60.0,
                    encodedGeometry.length());

            return encodedGeometry;

        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            log.error("[OSRM] Request was interrupted: {}", e.getMessage());
            return null;
        } catch (Exception e) {
            log.error("[OSRM] Failed to fetch road polyline: {}", e.getMessage(), e);
            return null;
        }
    }
}
