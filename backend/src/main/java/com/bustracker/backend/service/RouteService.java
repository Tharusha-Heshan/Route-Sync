// Code from: RouteService.java
package com.bustracker.backend.service;

import com.bustracker.backend.model.LatLng;
import com.bustracker.backend.model.Route;
import org.springframework.stereotype.Service;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.JsonNode;

import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;

@Service
public class RouteService {

    private final Map<String, Route> routes = new ConcurrentHashMap<>();
    private final Map<String, LatLng> dynamicRouteLocations = new ConcurrentHashMap<>();

    private static final String[] COLOR_PALETTE = {
            "#3b82f6", "#f97316", "#ec4899", "#10b981", "#8b5cf6",
            "#ef4444", "#06b6d4", "#f59e0b", "#6366f1", "#14b8a6"
    };

    public List<Route> getAllRoutes() {
        return new ArrayList<>(routes.values());
    }

    public Route getRoute(String routeId) {
        return routes.get(routeId);
    }

    public LatLng getCityCoordinates(String cityName) {
        return dynamicRouteLocations.get(cityName);
    }

    public List<Map<String, Object>> searchCities(String query) {
        if (query == null || query.trim().length() < 2) {
            return Collections.emptyList();
        }

        try {
            String encodedQuery = URLEncoder.encode(query.trim(), StandardCharsets.UTF_8);
            String url = String.format(
                    "https://nominatim.openstreetmap.org/search?q=%s&format=json&addressdetails=1&limit=5&countrycodes=lk",
                    encodedQuery
            );

            HttpClient client = HttpClient.newBuilder()
                    .connectTimeout(Duration.ofSeconds(4))
                    .build();

            HttpRequest request = HttpRequest.newBuilder()
                    .uri(URI.create(url))
                    .header("User-Agent", "BusTrackerApp/1.0 (contact: developer@domain.com)")
                    .timeout(Duration.ofSeconds(4))
                    .build();

            HttpResponse<String> response = client.send(request, HttpResponse.BodyHandlers.ofString());

            if (response.statusCode() == 200) {
                ObjectMapper mapper = new ObjectMapper();
                JsonNode root = mapper.readTree(response.body());
                List<Map<String, Object>> results = new ArrayList<>();

                if (root.isArray()) {
                    for (JsonNode node : root) {
                        String displayName = node.path("display_name").asText();
                        double lat = node.path("lat").asDouble();
                        double lon = node.path("lon").asDouble();

                        LatLng latLng = new LatLng(lat, lon);
                        dynamicRouteLocations.put(displayName, latLng);

                        Map<String, Object> cityData = new HashMap<>();
                        cityData.put("name", displayName);
                        cityData.put("latitude", lat);
                        cityData.put("longitude", lon);
                        results.add(cityData);
                    }
                }
                return results;
            }
        } catch (Exception e) {
            System.err.println("Geocoding API search query failed: " + e.getMessage());
        }
        return Collections.emptyList();
    }

    public Route createDynamicRoute(String routeId, String originCity, String destCity) {
        LatLng origin = dynamicRouteLocations.get(originCity);
        LatLng dest = dynamicRouteLocations.get(destCity);

        if (origin == null || dest == null) {
            System.err.println("Cannot build dynamic route: Origin or Destination missing from lookup cache.");
            return null;
        }

        List<LatLng> path = fetchActualRoute(origin, dest);

        if (path == null || path.isEmpty()) {
            path = new ArrayList<>();
            int numPoints = 30;
            for (int i = 0; i <= numPoints; i++) {
                double fraction = (double) i / numPoints;
                double lat = origin.latitude() + (dest.latitude() - origin.latitude()) * fraction;
                double lng = origin.longitude() + (dest.longitude() - origin.longitude()) * fraction;
                path.add(new LatLng(lat, lng));
            }
        }

        String color = COLOR_PALETTE[new Random().nextInt(COLOR_PALETTE.length)];
        String shortOrigin = originCity.split(",")[0];
        String shortDest = destCity.split(",")[0];

        Route route = new Route(routeId, shortOrigin + " → " + shortDest, color, path);
        routes.put(routeId, route);
        return route;
    }

    private List<LatLng> fetchActualRoute(LatLng origin, LatLng dest) {
        try {
            String url = String.format(Locale.US,
                    "http://router.project-osrm.org/route/v1/driving/%f,%f;%f,%f?overview=full&geometries=geojson",
                    origin.longitude(), origin.latitude(),
                    dest.longitude(), dest.latitude());

            HttpClient client = HttpClient.newBuilder()
                    .connectTimeout(Duration.ofSeconds(4))
                    .build();

            HttpRequest request = HttpRequest.newBuilder()
                    .uri(URI.create(url))
                    .header("User-Agent", "BusTrackerApp/1.0")
                    .timeout(Duration.ofSeconds(4))
                    .build();

            HttpResponse<String> response = client.send(request, HttpResponse.BodyHandlers.ofString());

            if (response.statusCode() == 200) {
                ObjectMapper mapper = new ObjectMapper();
                JsonNode root = mapper.readTree(response.body());
                JsonNode routesNode = root.path("routes");
                if (routesNode.isArray() && !routesNode.isEmpty()) {
                    JsonNode coordinates = routesNode.get(0).path("geometry").path("coordinates");
                    if (coordinates.isArray() && !coordinates.isEmpty()) {
                        List<LatLng> path = new ArrayList<>();
                        for (JsonNode coord : coordinates) {
                            double lng = coord.get(0).asDouble();
                            double lat = coord.get(1).asDouble();
                            path.add(new LatLng(lat, lng));
                        }
                        return path;
                    }
                }
            }
        } catch (Exception e) {
            System.err.println("Failed to fetch exact route from OSRM: " + e.getMessage());
        }
        return null;
    }

    public void removeRoute(String routeId) {
        routes.remove(routeId);
    }
}