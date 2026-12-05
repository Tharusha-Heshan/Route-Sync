package com.bustracker.backend.controller;

import com.bustracker.backend.security.RateLimiter;
import com.bustracker.backend.service.location.LocationSearchService;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.Collections;
import java.util.List;
import java.util.Map;

/**
 * Place search for the stop pickers and names for map pins (Nominatim, through the backend). Limited per
 * client IP so one visitor can't push us past Nominatim's usage policy.
 */
@RestController
@RequestMapping("/api/locations")
@CrossOrigin(origins = "*")
public class LocationSearchController {

    private static final int SEARCHES_PER_MINUTE = 60;
    private static final int REVERSE_PER_MINUTE = 30;

    private final LocationSearchService locationSearchService;
    private final RateLimiter rateLimiter;

    public LocationSearchController(LocationSearchService locationSearchService, RateLimiter rateLimiter) {
        this.locationSearchService = locationSearchService;
        this.rateLimiter = rateLimiter;
    }

    @GetMapping("/search")
    public ResponseEntity<List<Map<String, Object>>> searchLocations(
            @RequestParam(value = "query", required = false, defaultValue = "") String query,
            HttpServletRequest request
    ) {
        if (query == null || query.trim().length() < 2) {
            return ResponseEntity.ok(Collections.emptyList());
        }
        rateLimiter.check("places-search:" + request.getRemoteAddr(), SEARCHES_PER_MINUTE, 60_000L);
        return ResponseEntity.ok(locationSearchService.searchLocations(query));
    }

    @GetMapping("/reverse")
    public ResponseEntity<Map<String, Object>> reverseGeocode(
            @RequestParam("lat") double lat,
            @RequestParam("lng") double lng,
            HttpServletRequest request
    ) {
        rateLimiter.check("places-reverse:" + request.getRemoteAddr(), REVERSE_PER_MINUTE, 60_000L);
        return ResponseEntity.ok(locationSearchService.reverseGeocode(lat, lng));
    }
}
