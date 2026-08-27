package com.bustracker.backend.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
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
import java.util.Map;

@Service
public class LocationSearchService {

    private static final String NOMINATIM_URL =
            "https://nominatim.openstreetmap.org/search";

    private static final String USER_AGENT =
            "OmniBusTracker/1.0 (bus tracking application)";

    private final ObjectMapper objectMapper;
    private final HttpClient httpClient;

    public LocationSearchService(ObjectMapper objectMapper) {
        this.objectMapper = objectMapper;

        this.httpClient = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(5))
                .build();
    }

    public List<Map<String, Object>> searchLocations(String query) {

        if (query == null || query.trim().length() < 2) {
            return Collections.emptyList();
        }

        try {
            String encodedQuery = URLEncoder.encode(
                    query.trim(),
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

                String placeName =
                        place.path("display_name")
                                .asText("");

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