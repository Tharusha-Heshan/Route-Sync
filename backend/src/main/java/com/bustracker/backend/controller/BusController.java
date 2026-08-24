package com.bustracker.backend.controller;

import com.bustracker.backend.DTOs.BusRegistrationRequest;
import com.bustracker.backend.model.Bus;
import com.bustracker.backend.model.Owner;
import com.bustracker.backend.model.RouteLocation;
import com.bustracker.backend.model.RouteStop;
import com.bustracker.backend.repository.BusRepository;
import com.bustracker.backend.repository.OwnerRepository;
import com.bustracker.backend.service.BusSimulationService;
import com.bustracker.backend.service.RouteService;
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
    private final RouteService routeService;

    public BusController(BusSimulationService simulationService, BusRepository busRepository, OwnerRepository ownerRepository, RouteService routeService) {
        this.simulationService = simulationService;
        this.busRepository = busRepository;
        this.ownerRepository = ownerRepository;
        this.routeService = routeService;
    }


    /*
     * Kept temporarily for the existing city-search functionality.
     * The new owner registration screen uses Google Places directly.
     */
    @GetMapping("/cities")
    public List<Map<String, Object>> getCities(@RequestParam(value = "query", required = false, defaultValue = "") String query) {
        if (query.trim().length() < 2) {
            return Collections.emptyList();
        }

        return routeService.searchCities(query);
    }


    @GetMapping("/active")
    public List<Bus> getActiveBuses() {
        return busRepository.findByActiveTrue();
    }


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

            response.put("middleStops", bus.getMiddleStops());

            response.put("active", bus.isActive());

            response.put("latitude", bus.getLatitude());
            response.put("longitude", bus.getLongitude());
            response.put("speed", bus.getSpeed());
            response.put("heading", bus.getHeading());
            response.put("status", bus.getStatus());

            return ResponseEntity.ok(response);

        } catch (Exception e) {

            return ResponseEntity.status(HttpStatus.FORBIDDEN).body(Map.of("error", "Authentication failed: " + e.getMessage()));
        }
    }


    @PostMapping("/register")
    public ResponseEntity<?> registerBus(@RequestHeader(value = "Authorization", required = false) String authorizationHeader,

                                         @RequestBody BusRegistrationRequest request) {

        try {

            // --------------------------------
            // 1. Validate Authorization
            // --------------------------------

            if (authorizationHeader == null || !authorizationHeader.startsWith("Bearer ")) {

                return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(Map.of("error", "Access Denied: Missing authentication token."));
            }


            String idToken = authorizationHeader.substring(7);

            FirebaseToken decodedToken = FirebaseAuth.getInstance().verifyIdToken(idToken);


            String ownerUid = decodedToken.getUid();
            String ownerEmail = decodedToken.getEmail();


            // --------------------------------
            // 2. Validate registration data
            // --------------------------------

            if (isBlank(request.getPlateNumber()) || isBlank(request.getRouteNumber()) || isBlank(request.getOriginCity()) || isBlank(request.getDestinationCity()) || request.getOriginLocation() == null || request.getDestinationLocation() == null) {

                return ResponseEntity.badRequest().body(Map.of("error", "Plate number, route number, origin, destination and exact locations are required."));
            }


            // --------------------------------
            // 3. Find or create owner
            // --------------------------------

            Owner owner = ownerRepository.findById(ownerUid).orElseGet(() -> ownerRepository.save(new Owner(ownerUid, ownerEmail)));


            // --------------------------------
            // 4. One bus per owner
            // --------------------------------

            Optional<Bus> existingBus = busRepository.findByOwnerFirebaseUid(ownerUid);

            if (existingBus.isPresent()) {

                return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(Map.of("error", "Registration Rejected: Each owner account is limited to exactly one bus."));
            }


            // --------------------------------
            // 5. Convert locations
            // --------------------------------

            RouteLocation originLocation = convertLocation(request.getOriginLocation());

            RouteLocation destinationLocation = convertLocation(request.getDestinationLocation());


            // --------------------------------
            // 6. Convert middle stops
            // --------------------------------

            List<RouteStop> middleStops = new ArrayList<>();

            if (request.getMiddleStops() != null) {

                for (int i = 0; i < request.getMiddleStops().size(); i++) {

                    BusRegistrationRequest.RouteLocationRequest stopRequest = request.getMiddleStops().get(i);

                    if (stopRequest == null) {
                        continue;
                    }

                    RouteLocation location = convertLocation(stopRequest);

                    if (location != null) {

                        middleStops.add(new RouteStop(location, i + 1));
                    }
                }
            }


            // --------------------------------
            // 7. Generate bus ID
            // --------------------------------

            String busId = "LIVE-" + UUID.randomUUID().toString().substring(0, 8);


            // --------------------------------
            // 8. Create Bus entity
            // --------------------------------

            Bus bus = new Bus();

            bus.setId(busId);
            bus.setPlateNumber(request.getPlateNumber().trim());
            bus.setRouteNumber(request.getRouteNumber().trim());

            bus.setBusType(isBlank(request.getBusType()) ? "Standard" : request.getBusType().trim());

            bus.setOriginLocation(originLocation);
            bus.setDestinationLocation(destinationLocation);
            bus.setMiddleStops(middleStops);

            bus.setActive(true);
            bus.setOwner(owner);


            // Initial live position = exact origin
            bus.setLatitude(originLocation.getLatitude());
            bus.setLongitude(originLocation.getLongitude());

            bus.setSpeed(0);
            bus.setHeading(0);
            bus.setStatus("ON_TIME");


            // --------------------------------
            // 9. Save database record
            // --------------------------------

            busRepository.save(bus);


            // --------------------------------
            // 10. Register in live simulation
            // --------------------------------

            simulationService.registerLiveBus(busId, bus.getPlateNumber(), bus.getRouteNumber(), ownerUid);


            simulationService.updateLiveBusLocation(busId, originLocation.getLatitude(), originLocation.getLongitude(), 0, 0);


            // --------------------------------
            // 11. Response
            // --------------------------------

            Map<String, Object> response = new HashMap<>();

            response.put("busId", busId);
            response.put("plateNumber", bus.getPlateNumber());
            response.put("routeNumber", bus.getRouteNumber());
            response.put("busType", bus.getBusType());

            response.put("originCity", originLocation.getCityName());

            response.put("destinationCity", destinationLocation.getCityName());

            response.put("originLocation", originLocation);

            response.put("destinationLocation", destinationLocation);

            response.put("middleStops", middleStops);

            response.put("active", true);

            return ResponseEntity.ok(response);

        } catch (Exception e) {

            e.printStackTrace();

            return ResponseEntity.status(HttpStatus.FORBIDDEN).body(Map.of("error", "Authentication failed: " + e.getMessage()));
        }
    }


    @PutMapping("/{id}/toggle-active")
    public ResponseEntity<?> toggleActiveStatus(@PathVariable String id,

                                                @RequestHeader(value = "Authorization", required = false) String authorizationHeader,

                                                @RequestBody Map<String, Object> payload) {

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


            boolean activeState = payload.containsKey("active") && Boolean.parseBoolean(String.valueOf(payload.get("active")));


            bus.setActive(activeState);
            busRepository.save(bus);


            if (!activeState) {

                simulationService.removeBus(id);

            } else {

                simulationService.registerLiveBus(id, bus.getPlateNumber(), bus.getRouteNumber(), ownerUid);

                simulationService.updateLiveBusLocation(id, bus.getLatitude(), bus.getLongitude(), bus.getSpeed(), bus.getHeading());
            }


            return ResponseEntity.ok(Map.of("status", "updated", "active", activeState));

        } catch (Exception e) {

            return ResponseEntity.status(HttpStatus.FORBIDDEN).body(Map.of("error", "Auth failed: " + e.getMessage()));
        }
    }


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


        double lat = payload.containsKey("latitude") ? Double.parseDouble(String.valueOf(payload.get("latitude"))) : 0.0;


        double lng = payload.containsKey("longitude") ? Double.parseDouble(String.valueOf(payload.get("longitude"))) : 0.0;


        double speed = payload.containsKey("speed") ? Double.parseDouble(String.valueOf(payload.get("speed"))) : 0.0;


        double heading = payload.containsKey("heading") ? Double.parseDouble(String.valueOf(payload.get("heading"))) : 0.0;


        simulationService.updateLiveBusLocation(id, lat, lng, speed, heading);


        bus.setLatitude(lat);
        bus.setLongitude(lng);
        bus.setSpeed(speed);
        bus.setHeading(heading);

        busRepository.save(bus);


        return ResponseEntity.ok(Map.of("status", "ok"));
    }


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


            simulationService.removeBus(id);


            Owner owner = bus.getOwner();

            if (owner != null) {
                owner.setBus(null);
                ownerRepository.save(owner);
            }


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

        return new RouteLocation(request.getPlaceId(), request.getPlaceName(), request.getFormattedAddress(), request.getCityName(), request.getLatitude(), request.getLongitude());
    }


    private boolean isBlank(String value) {
        return value == null || value.trim().isEmpty();
    }
}