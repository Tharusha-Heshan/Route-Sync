package com.bustracker.backend.controller;

import com.bustracker.backend.dto.request.BusRegistrationRequest;
import com.bustracker.backend.entity.Bus;
import com.bustracker.backend.security.OwnerAuthService;
import com.bustracker.backend.security.RateLimiter;
import com.bustracker.backend.service.bus.BusService;
import com.google.firebase.auth.FirebaseToken;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.Collections;
import java.util.List;
import java.util.Map;

/**
 * Buses: public search for passengers, and owner endpoints for registering, editing and sharing
 * a bus. Owner endpoints need "Authorization: Bearer <Firebase ID token>"; errors are returned as
 * {"error": "..."} by ApiExceptionHandler.
 */
@RestController
@RequestMapping("/api/buses")
@CrossOrigin(origins = "*")
public class BusController {

    private static final String AUTH = "Authorization";

    private static final int PREVIEWS_PER_HOUR = 30;

    private final BusService busService;
    private final OwnerAuthService ownerAuth;
    private final RateLimiter rateLimiter;

    public BusController(BusService busService, OwnerAuthService ownerAuth, RateLimiter rateLimiter) {
        this.busService = busService;
        this.ownerAuth = ownerAuth;
        this.rateLimiter = rateLimiter;
    }

    // -------------------------------------------------
    // Passenger (public)
    // -------------------------------------------------

    @GetMapping("/active")
    public List<Bus> getActiveBuses() {
        return busService.findActiveBuses();
    }

    @GetMapping("/origins")
    public ResponseEntity<List<String>> getOriginCities() {
        return ResponseEntity.ok(busService.findOriginCities());
    }

    @GetMapping("/destinations")
    public ResponseEntity<List<String>> getDestinationCities() {
        return ResponseEntity.ok(busService.findDestinationCities());
    }

    /** Active buses matching the selected origin and destination, taking travelDirection into account. */
    @GetMapping("/search")
    public ResponseEntity<List<Bus>> searchBuses(@RequestParam String origin, @RequestParam String destination) {
        if (isBlank(origin) || isBlank(destination)) {
            return ResponseEntity.badRequest().body(Collections.emptyList());
        }
        return ResponseEntity.ok(busService.searchBuses(origin, destination));
    }

    // -------------------------------------------------
    // Owner
    // -------------------------------------------------

    /** The bus belonging to the signed-in owner (404 when none is registered). */
    @GetMapping("/my-bus")
    public ResponseEntity<?> getMyBus(@RequestHeader(value = AUTH, required = false) String authorization) {
        return ResponseEntity.ok(busService.getOwnerBus(ownerAuth.requireOwnerUid(authorization)));
    }

    @PostMapping("/register")
    public ResponseEntity<?> registerBus(@RequestHeader(value = AUTH, required = false) String authorization,
                                         @RequestBody BusRegistrationRequest request) {
        FirebaseToken token = ownerAuth.verify(authorization);
        return ResponseEntity.ok(busService.registerBus(token.getUid(), token.getEmail(), request));
    }

    /**
     * Road path for the stops in the owner's form, computed on the server (Google, then OSRM).
     * Nothing is stored; registering or saving the route computes it again from the stops.
     */
    @PostMapping("/route-preview")
    public ResponseEntity<?> previewRoute(@RequestHeader(value = AUTH, required = false) String authorization,
                                          @RequestBody BusRegistrationRequest request) {
        String ownerUid = ownerAuth.requireOwnerUid(authorization);
        rateLimiter.check("route-preview:" + ownerUid, PREVIEWS_PER_HOUR, 3_600_000L);
        return ResponseEntity.ok(busService.previewRoute(request));
    }

    /** Body {"active": true|false}; without it, sharing is toggled. */
    @PutMapping("/{id}/toggle-active")
    public ResponseEntity<?> toggleActiveStatus(@PathVariable String id,
                                                @RequestHeader(value = AUTH, required = false) String authorization,
                                                @RequestBody(required = false) Map<String, Object> payload) {
        String ownerUid = ownerAuth.requireOwnerUid(authorization);
        Bus bus = ownerAuth.requireOwnedBus(id, ownerUid);
        Boolean active = payload != null && payload.containsKey("active")
                ? Boolean.parseBoolean(String.valueOf(payload.get("active")))
                : null;
        boolean activeState = busService.setActive(bus, ownerUid, active);
        return ResponseEntity.ok(Map.of("status", "updated", "active", activeState));
    }

    /** Body {"direction": "FORWARD"|"REVERSE"}. */
    @PutMapping("/{id}/direction")
    public ResponseEntity<?> switchDirection(@PathVariable String id,
                                             @RequestHeader(value = AUTH, required = false) String authorization,
                                             @RequestBody Map<String, String> payload) {
        String ownerUid = ownerAuth.requireOwnerUid(authorization);
        Bus bus = ownerAuth.requireOwnedBus(id, ownerUid);
        return ResponseEntity.ok(busService.switchDirection(bus, ownerUid, payload.getOrDefault("direction", "FORWARD")));
    }

    /** Edit the bus details and route (plate, route number, start, stops, end). */
    @PutMapping("/{id}/route")
    public ResponseEntity<?> updateRoute(@PathVariable String id,
                                         @RequestHeader(value = AUTH, required = false) String authorization,
                                         @RequestBody BusRegistrationRequest request) {
        String ownerUid = ownerAuth.requireOwnerUid(authorization);
        Bus bus = ownerAuth.requireOwnedBus(id, ownerUid);
        return ResponseEntity.ok(busService.updateRoute(bus, ownerUid, request));
    }

    /** Next scheduled trip start time and direction, shown while the bus is not sharing. */
    @PutMapping("/{id}/next-trip")
    public ResponseEntity<?> setNextTrip(@PathVariable String id,
                                         @RequestHeader(value = AUTH, required = false) String authorization,
                                         @RequestBody Map<String, String> payload) {
        String ownerUid = ownerAuth.requireOwnerUid(authorization);
        Bus bus = ownerAuth.requireOwnedBus(id, ownerUid);
        return ResponseEntity.ok(busService.setNextTrip(bus, ownerUid, payload));
    }

    /** Owner GPS position; may switch sharing off when the bus has left its route. */
    @PostMapping("/{id}/location")
    public ResponseEntity<?> updateLocation(@PathVariable String id,
                                            @RequestHeader(value = AUTH, required = false) String authorization,
                                            @RequestBody Map<String, Object> payload) {
        String ownerUid = ownerAuth.requireOwnerUid(authorization);
        Bus bus = ownerAuth.requireOwnedBus(id, ownerUid);
        return ResponseEntity.ok(busService.updateLocation(bus, payload));
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<?> removeBus(@PathVariable String id,
                                       @RequestHeader(value = AUTH, required = false) String authorization) {
        String ownerUid = ownerAuth.requireOwnerUid(authorization);
        Bus bus = ownerAuth.requireOwnedBus(id, ownerUid);
        busService.deleteBus(bus);
        return ResponseEntity.ok(Map.of("status", "removed"));
    }

    private static boolean isBlank(String value) {
        return value == null || value.trim().isEmpty();
    }
}
