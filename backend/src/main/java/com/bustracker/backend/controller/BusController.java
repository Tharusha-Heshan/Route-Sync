package com.bustracker.backend.controller;

import com.bustracker.backend.DTOs.BusRegistrationRequest;
import com.bustracker.backend.model.Bus;
import com.bustracker.backend.model.Owner;
import com.bustracker.backend.model.RouteLocation;
import com.bustracker.backend.model.RouteWaypoint;
import com.bustracker.backend.repository.BusRepository;
import com.bustracker.backend.repository.OwnerRepository;
import com.bustracker.backend.service.BusSimulationService;
import com.google.firebase.auth.FirebaseAuth;
import com.google.firebase.auth.FirebaseToken;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.util.*;

@RestController
@RequestMapping("/api/buses")
@CrossOrigin(origins = "*")
public class BusController {

    private final BusSimulationService simulationService;
    private final BusRepository busRepository;
    private final OwnerRepository ownerRepository;
    private final com.bustracker.backend.service.graph.TransitGraphService transitGraphService;

    public BusController(
            BusSimulationService simulationService,
            BusRepository busRepository,
            OwnerRepository ownerRepository,
            com.bustracker.backend.service.graph.TransitGraphService transitGraphService
    ) {
        this.simulationService = simulationService;
        this.busRepository = busRepository;
        this.ownerRepository = ownerRepository;
        this.transitGraphService = transitGraphService;
    }

    /*
     * Return all active buses.
     */
    @GetMapping("/active")
    public List<Bus> getActiveBuses() {
        return busRepository.findByActiveTrue();
    }

    @GetMapping("/origins")
    public ResponseEntity<List<String>> getOriginCities() {

        return ResponseEntity.ok(
                busRepository.findDistinctActiveOriginCities()
        );
    }

    /*
     * Return available destination cities.
     */
    @GetMapping("/destinations")
    public ResponseEntity<List<String>> getDestinationCities() {

        return ResponseEntity.ok(
                busRepository.findDistinctActiveDestinationCities()
        );
    }
    /*
     * Return active buses matching the selected origin and destination, taking into account travelDirection.
     */
    @GetMapping("/search")
    public ResponseEntity<List<Bus>> searchBuses(
            @RequestParam String origin,
            @RequestParam String destination
    ) {

        if (isBlank(origin) || isBlank(destination)) {
            return ResponseEntity.badRequest().body(Collections.emptyList());
        }

        List<Bus> buses =
                busRepository.findActiveBusesByDirectionalRoute(
                        origin.trim(),
                        destination.trim()
                );

        // Tell the app where each bus cannot stop (expressway sections) along its stored route.
        for (Bus bus : buses) {
            bus.setNoStopRanges(transitGraphService.getNoStopRanges(bus.getId()));
            bus.setNoStopPathPoints(transitGraphService.getRoutePointCount(bus.getId()));
        }

        return ResponseEntity.ok(buses);
    }

    /*
     * Load the bus belonging to the currently authenticated owner.
     */
    @GetMapping("/my-bus")
    public ResponseEntity<?> getMyBus(@RequestHeader(value = "Authorization", required = false) String authorizationHeader) {

        try {

            if (authorizationHeader == null || !authorizationHeader.startsWith("Bearer ")) {

                return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(Map.of("error", "Access Denied"));
            }

            String idToken = authorizationHeader.substring(7);

            FirebaseToken decodedToken = FirebaseAuth.getInstance().verifyIdToken(idToken);

            String ownerUid = decodedToken.getUid();

            Optional<Bus> existingBus = busRepository.findByOwnerFirebaseUid(ownerUid);

            if (existingBus.isEmpty()) {

                return ResponseEntity.status(HttpStatus.NOT_FOUND).body(Map.of("error", "No bus registered for this owner."));
            }

            Bus bus = existingBus.get();

            Map<String, Object> response = new HashMap<>();

            response.put("busId", bus.getId());
            response.put("plateNumber", bus.getPlateNumber());
            response.put("routeNumber", bus.getRouteNumber());
            response.put("busType", bus.getBusType());

            response.put("originCity", bus.getOriginLocation() != null ? bus.getOriginLocation().getCityName() : null);
            response.put("destinationCity", bus.getDestinationLocation() != null ? bus.getDestinationLocation().getCityName() : null);

            response.put("originLocation", bus.getOriginLocation());
            response.put("destinationLocation", bus.getDestinationLocation());

            response.put("waypoints", bus.getWaypoints());
            response.put("active", bus.isActive());

            response.put("travelDirection", bus.getTravelDirection() != null ? bus.getTravelDirection() : "FORWARD");
            response.put("nextDepartureTime", bus.getNextDepartureTime());
            response.put("nextTripDirection", bus.getNextTripDirection());
            response.put("routePolyline", bus.getRoutePolyline());

            return ResponseEntity.ok(response);

        } catch (Exception e) {

            return ResponseEntity.status(HttpStatus.FORBIDDEN).body(Map.of("error", "Authentication failed: " + e.getMessage()));
        }
    }

    /*
     * Register a new bus.
     */
    @PostMapping("/register")
    public ResponseEntity<?> registerBus(@RequestHeader(value = "Authorization", required = false) String authorizationHeader,

                                         @RequestBody BusRegistrationRequest request) {

        try {

            // -----------------------------------------
            // 1. Validate authorization
            // -----------------------------------------

            if (authorizationHeader == null || !authorizationHeader.startsWith("Bearer ")) {

                return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(Map.of("error", "Access Denied: Missing authentication token."));
            }

            String idToken = authorizationHeader.substring(7);

            FirebaseToken decodedToken = FirebaseAuth.getInstance().verifyIdToken(idToken);

            String ownerUid = decodedToken.getUid();

            String ownerEmail = decodedToken.getEmail();

            // -----------------------------------------
            // 2. Validate registration data
            // -----------------------------------------

            if (isBlank(request.getPlateNumber()) || isBlank(request.getRouteNumber()) || request.getOriginLocation() == null || request.getDestinationLocation() == null) {

                return ResponseEntity.badRequest().body(Map.of("error", "Plate number, route number, origin and destination are required."));
            }

            // -----------------------------------------
            // 3. Find or create owner
            // -----------------------------------------

            Owner owner = ownerRepository.findById(ownerUid).orElseGet(() -> ownerRepository.save(new Owner(ownerUid, ownerEmail)));

            // -----------------------------------------
            // 4. One bus per owner
            // -----------------------------------------

            Optional<Bus> existingBus = busRepository.findByOwnerFirebaseUid(ownerUid);

            if (existingBus.isPresent()) {

                return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(Map.of("error", "Each owner account is limited to one bus."));
            }

            // -----------------------------------------
            // 5. Convert origin and destination
            // -----------------------------------------

            RouteLocation originLocation = convertLocation(request.getOriginLocation());

            RouteLocation destinationLocation = convertLocation(request.getDestinationLocation());

            if (originLocation == null || destinationLocation == null) {

                return ResponseEntity.badRequest().body(Map.of("error", "Invalid origin or destination location."));
            }

            // -----------------------------------------
            // 6. Convert middle locations to waypoints
            // -----------------------------------------

            List<RouteWaypoint> waypoints = new ArrayList<>();

            if (request.getMiddleStops() != null) {

                for (int i = 0; i < request.getMiddleStops().size(); i++) {

                    BusRegistrationRequest.RouteLocationRequest waypointRequest = request.getMiddleStops().get(i);

                    if (waypointRequest == null) {
                        continue;
                    }

                    RouteLocation waypointLocation = convertLocation(waypointRequest);

                    if (waypointLocation != null) {

                        /*
                         * orderIndex:
                         *
                         * 1 = first waypoint
                         * 2 = second waypoint
                         * etc.
                         */
                        waypoints.add(new RouteWaypoint(waypointLocation, i + 1));
                    }
                }
            }

            // -----------------------------------------
            // 7. Generate bus ID
            // -----------------------------------------

            String busId = "LIVE-" + UUID.randomUUID().toString().substring(0, 8);


            // -----------------------------------------
            // 8. Create Bus entity
            // -----------------------------------------

            Bus bus = new Bus();

            bus.setId(busId);

            bus.setPlateNumber(request.getPlateNumber().trim());

            bus.setRouteNumber(request.getRouteNumber().trim());

            bus.setBusType(isBlank(request.getBusType()) ? "Standard" : request.getBusType().trim());

            bus.setOriginLocation(originLocation);

            bus.setDestinationLocation(destinationLocation);

            bus.setWaypoints(waypoints);

            bus.setRoutePolyline(request.getRoutePolyline());

            if (request.getH3Cells() != null && !request.getH3Cells().isEmpty()) {
                try {
                    bus.setH3Cells(new com.fasterxml.jackson.databind.ObjectMapper().writeValueAsString(request.getH3Cells()));
                } catch (Exception ignored) {}
            }

            bus.setActive(true);

            bus.setOwner(owner);

            // -----------------------------------------
            // 10. Save bus to database
            // -----------------------------------------

            busRepository.save(bus);

            // -----------------------------------------
            // 11. Register live tracking & in-memory transit graph
            // -----------------------------------------

            simulationService.registerLiveBus(bus, ownerUid);
            transitGraphService.addOrUpdateBusRoute(bus);

            /*
             * Initial live position is the exact
             * starting location.
             *
             * This is kept ONLY in memory/WebSocket state.
             */
            simulationService.updateLiveBusLocation(busId, originLocation.getLatitude(), originLocation.getLongitude(), 0, 0);

            // -----------------------------------------
            // 12. Response
            // -----------------------------------------

            Map<String, Object> response = new HashMap<>();

            response.put("busId", busId);

            response.put("plateNumber", bus.getPlateNumber());

            response.put("routeNumber", bus.getRouteNumber());

            response.put("busType", bus.getBusType());

            response.put("originCity", originLocation.getCityName());

            response.put("destinationCity", destinationLocation.getCityName());

            response.put("originLocation", originLocation);

            response.put("destinationLocation", destinationLocation);

            response.put("waypoints", waypoints);

            response.put("routePolyline", bus.getRoutePolyline());

            response.put("active", true);

            return ResponseEntity.ok(response);

        } catch (Exception e) {

            e.printStackTrace();

            return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR).body(Map.of("error", "Bus registration failed: " + e.getMessage()));
        }
    }

    // -------------------------------------------------
    // Toggle active state
    // -------------------------------------------------

    @PutMapping("/{id}/toggle-active")
    public ResponseEntity<?> toggleActiveStatus(@PathVariable String id,

                                                @RequestHeader(value = "Authorization", required = false) String authorizationHeader,

                                                @RequestBody(required = false) Map<String, Object> payload) {

        try {

            if (authorizationHeader == null || !authorizationHeader.startsWith("Bearer ")) {

                return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(Map.of("error", "Access Denied"));
            }

            String idToken = authorizationHeader.substring(7);

            FirebaseToken decodedToken = FirebaseAuth.getInstance().verifyIdToken(idToken);

            String ownerUid = decodedToken.getUid();

            Optional<Bus> busOptional = busRepository.findById(id);

            if (busOptional.isEmpty()) {

                return ResponseEntity.status(HttpStatus.NOT_FOUND).body(Map.of("error", "Target bus record not found."));
            }

            Bus bus = busOptional.get();

            if (!bus.getOwner().getFirebaseUid().equals(ownerUid)) {

                return ResponseEntity.status(HttpStatus.FORBIDDEN).body(Map.of("error", "Unauthorized access."));
            }

            boolean activeState;
            if (payload != null && payload.containsKey("active")) {
                activeState = Boolean.parseBoolean(String.valueOf(payload.get("active")));
            } else {
                activeState = !bus.isActive();
            }

            bus.setActive(activeState);

            busRepository.save(bus);

            if (!activeState) {

                /*
                 * Stop broadcasting this bus.
                 */
                simulationService.removeBus(id);

            } else {

                /*
                 * Add bus back to live memory.
                 */
                simulationService.registerLiveBus(bus, ownerUid);

                /*
                 * Restart from origin.
                 *
                 * The actual current location will be
                 * updated by the owner's GPS afterwards.
                 */
                if (bus.getOriginLocation() != null) {

                    simulationService.updateLiveBusLocation(id, bus.getOriginLocation().getLatitude(), bus.getOriginLocation().getLongitude(), 0, 0);
                }
            }

            return ResponseEntity.ok(Map.of("status", "updated", "active", activeState));

        } catch (Exception e) {

            return ResponseEntity.status(HttpStatus.FORBIDDEN).body(Map.of("error", "Auth failed: " + e.getMessage()));
        }
    }

    /*
     * Switch travel direction ("FORWARD" vs "REVERSE").
     */
    @PutMapping("/{id}/direction")
    public ResponseEntity<?> switchDirection(
            @PathVariable String id,
            @RequestHeader(value = "Authorization", required = false) String authorizationHeader,
            @RequestBody Map<String, String> payload
    ) {
        if (authorizationHeader == null || !authorizationHeader.startsWith("Bearer ")) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(Map.of("error", "Access Denied"));
        }

        try {
            String idToken = authorizationHeader.substring(7);
            FirebaseToken decodedToken = FirebaseAuth.getInstance().verifyIdToken(idToken);
            String ownerUid = decodedToken.getUid();

            Optional<Bus> existingBus = busRepository.findById(id);
            if (existingBus.isEmpty()) {
                return ResponseEntity.status(HttpStatus.NOT_FOUND).body(Map.of("error", "Bus not found"));
            }

            Bus bus = existingBus.get();
            if (bus.getOwner() == null || !bus.getOwner().getFirebaseUid().equals(ownerUid)) {
                return ResponseEntity.status(HttpStatus.FORBIDDEN).body(Map.of("error", "Unauthorized"));
            }

            String direction = payload.getOrDefault("direction", "FORWARD");
            if (!"FORWARD".equalsIgnoreCase(direction) && !"REVERSE".equalsIgnoreCase(direction)) {
                direction = "FORWARD";
            }

            bus.setTravelDirection(direction.toUpperCase());
            busRepository.save(bus);

            // Update live memory if bus is currently active
            if (bus.isActive()) {
                simulationService.registerLiveBus(bus, ownerUid);
            }

            // Invalidate and update node in transit graph
            transitGraphService.addOrUpdateBusRoute(bus);

            return ResponseEntity.ok(Map.of(
                    "status", "direction_updated",
                    "travelDirection", bus.getTravelDirection(),
                    "originCity", "REVERSE".equalsIgnoreCase(bus.getTravelDirection()) && bus.getDestinationLocation() != null
                            ? bus.getDestinationLocation().getCityName()
                            : (bus.getOriginLocation() != null ? bus.getOriginLocation().getCityName() : null),
                    "destinationCity", "REVERSE".equalsIgnoreCase(bus.getTravelDirection()) && bus.getOriginLocation() != null
                            ? bus.getOriginLocation().getCityName()
                            : (bus.getDestinationLocation() != null ? bus.getDestinationLocation().getCityName() : null)
            ));

        } catch (Exception e) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN).body(Map.of("error", "Direction update failed: " + e.getMessage()));
        }
    }

    /*
     * Set next scheduled trip start time and direction when bus is idle.
     */
    @PutMapping("/{id}/next-trip")
    public ResponseEntity<?> setNextTrip(
            @PathVariable String id,
            @RequestHeader(value = "Authorization", required = false) String authorizationHeader,
            @RequestBody Map<String, String> payload
    ) {
        if (authorizationHeader == null || !authorizationHeader.startsWith("Bearer ")) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(Map.of("error", "Access Denied"));
        }

        try {
            String idToken = authorizationHeader.substring(7);
            FirebaseToken decodedToken = FirebaseAuth.getInstance().verifyIdToken(idToken);
            String ownerUid = decodedToken.getUid();

            Optional<Bus> existingBus = busRepository.findById(id);
            if (existingBus.isEmpty()) {
                return ResponseEntity.status(HttpStatus.NOT_FOUND).body(Map.of("error", "Bus not found"));
            }

            Bus bus = existingBus.get();
            if (bus.getOwner() == null || !bus.getOwner().getFirebaseUid().equals(ownerUid)) {
                return ResponseEntity.status(HttpStatus.FORBIDDEN).body(Map.of("error", "Unauthorized"));
            }

            String nextTime = payload != null ? payload.get("nextDepartureTime") : null;
            String nextDir = payload != null ? payload.get("nextTripDirection") : null;

            if (nextTime != null && nextTime.trim().isEmpty()) {
                nextTime = null;
            }

            bus.setNextDepartureTime(nextTime);
            if (nextDir != null && (nextDir.equalsIgnoreCase("FORWARD") || nextDir.equalsIgnoreCase("REVERSE"))) {
                bus.setNextTripDirection(nextDir.toUpperCase());
            }

            busRepository.save(bus);

            // If bus is currently active, refresh live memory with the updated metadata.
            // If bus is inactive, do NOT add to activeBuses (keep it off live GPS tracking).
            if (bus.isActive()) {
                simulationService.registerLiveBus(bus, ownerUid);
            }

            return ResponseEntity.ok(Map.of(
                    "status", "next_trip_updated",
                    "nextDepartureTime", bus.getNextDepartureTime() != null ? bus.getNextDepartureTime() : "",
                    "nextTripDirection", bus.getNextTripDirection() != null ? bus.getNextTripDirection() : ""
            ));

        } catch (Exception e) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN).body(Map.of("error", "Next trip update failed: " + e.getMessage()));
        }
    }

    // -------------------------------------------------
    // Live location update
    // -------------------------------------------------

    @PostMapping("/{id}/location")
    public ResponseEntity<?> updateLocation(@PathVariable String id,

                                            @RequestHeader(value = "Authorization", required = false) String authorizationHeader,

                                            @RequestBody Map<String, Object> payload) {

        if (authorizationHeader == null || !authorizationHeader.startsWith("Bearer ")) {

            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(Map.of("error", "Access Denied"));
        }

        FirebaseToken decodedToken;

        try {

            String idToken = authorizationHeader.substring(7);

            decodedToken = FirebaseAuth.getInstance().verifyIdToken(idToken);

        } catch (Exception e) {

            return ResponseEntity.status(HttpStatus.FORBIDDEN).body(Map.of("error", "Authentication failed: " + e.getMessage()));
        }

        String ownerUid = decodedToken.getUid();

        Optional<Bus> busOptional = busRepository.findById(id);

        if (busOptional.isEmpty()) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND).body(Map.of("error", "Target bus record not found."));
        }

        Bus bus = busOptional.get();

        if (!bus.getOwner().getFirebaseUid().equals(ownerUid)) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN).body(Map.of("error", "Unauthorized access."));
        }

        if (!bus.isActive()) {
            return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(Map.of("error", "Location sharing turned off for this bus."));
        }

        double latitude = Double.parseDouble(String.valueOf(payload.get("latitude")));
        double longitude = Double.parseDouble(String.valueOf(payload.get("longitude")));
        simulationService.updateLiveBusLocation(id, latitude, longitude);
        return ResponseEntity.ok(Map.of("status", "ok"));
    }

    // -------------------------------------------------
    // Delete bus
    // -------------------------------------------------

    @DeleteMapping("/{id}")
    @Transactional
    public ResponseEntity<?> removeBus(@PathVariable String id,
                                       @RequestHeader(value = "Authorization", required = false) String authorizationHeader) {

        try {
            if (authorizationHeader == null || !authorizationHeader.startsWith("Bearer ")) {
                return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(Map.of("error", "Access Denied"));
            }

            String idToken = authorizationHeader.substring(7);
            FirebaseToken decodedToken = FirebaseAuth.getInstance().verifyIdToken(idToken);
            String ownerUid = decodedToken.getUid();
            Optional<Bus> busOptional = busRepository.findById(id);

            if (busOptional.isEmpty()) {
                return ResponseEntity.status(HttpStatus.NOT_FOUND).body(Map.of("error", "Unable to delete: target bus does not exist."));
            }

            Bus bus = busOptional.get();

            if (!bus.getOwner().getFirebaseUid().equals(ownerUid)) {
                return ResponseEntity.status(HttpStatus.FORBIDDEN).body(Map.of("error", "Unauthorized to delete this bus."));
            }

            /*
             * Remove from live WebSocket memory and route service.
             */
            simulationService.removeBus(id);

            /*
             * Clear owner relationship.
             */
            Owner owner = bus.getOwner();

            if (owner != null) {
                owner.setBus(null);
                ownerRepository.save(owner);
            }

            /*
             * Delete database record.
             *
             * Element collections such as waypoints
             * will also be removed by Hibernate.
             */
            busRepository.delete(bus);
            busRepository.flush();
            return ResponseEntity.ok(Map.of("status", "removed"));

        } catch (Exception e) {
            e.printStackTrace();
            return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR).body(Map.of("error", "Database deletion failed: " + e.getMessage()));
        }
    }

    // -------------------------------------------------
    // Helper methods
    // -------------------------------------------------

    private RouteLocation convertLocation(BusRegistrationRequest.RouteLocationRequest request) {
        if (request == null) {
            return null;
        }
        return new RouteLocation(request.getPlaceId(), request.getPlaceName(), request.getCityName(), request.getLatitude(), request.getLongitude());
    }

    private boolean isBlank(String value) {
        return value == null || value.trim().isEmpty();
    }
}