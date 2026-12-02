package com.bustracker.backend.controller;

import com.bustracker.backend.service.location.LocationSearchService;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.Collections;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/locations")
@CrossOrigin(origins = "*")
public class LocationSearchController {

    private final LocationSearchService locationSearchService;

    public LocationSearchController(
        LocationSearchService locationSearchService
    ) {
        this.locationSearchService =
            locationSearchService;
    }

    @GetMapping("/search")
    public ResponseEntity<List<Map<String, Object>>> searchLocations(
        @RequestParam(
                value = "query",
                required = false,
                defaultValue = ""
        )
        String query
    ) {

        if (query == null || query.trim().length() < 2) {
            return ResponseEntity.ok(
                    Collections.emptyList()
            );
        }

        return ResponseEntity.ok(
            locationSearchService.searchLocations(
                    query
            )
        );
    }

    @GetMapping("/reverse")
    public ResponseEntity<Map<String, Object>> reverseGeocode(
            @RequestParam("lat") double lat,
            @RequestParam("lng") double lng
    ) {
        return ResponseEntity.ok(
            locationSearchService.reverseGeocode(lat, lng)
        );
    }
}