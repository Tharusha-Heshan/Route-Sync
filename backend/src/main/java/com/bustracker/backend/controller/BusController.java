package com.bustracker.backend.controller;

import com.bustracker.backend.model.Bus;
import com.bustracker.backend.model.Owner;
import com.bustracker.backend.model.Route;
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
    private final RouteService routeService;
    private final BusRepository busRepository;
    private final OwnerRepository ownerRepository;

    public BusController(BusSimulationService simulationService,
                         RouteService routeService,
                         BusRepository busRepository,
                         OwnerRepository ownerRepository) {
        this.simulationService = simulationService;
        this.routeService = routeService;
        this.busRepository = busRepository;
        this.ownerRepository = ownerRepository;
    }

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
            if (existingBus.isPresent()) {
                Bus bus = existingBus.get();
                Route route = routeService.getRoute(bus.getRouteId());
                Map<String, Object> response = new HashMap<>();
                response.put("busId", bus.getId());
                response.put("routeId", bus.getRouteId());
                response.put("plateNumber", bus.getPlateNumber());
                response.put("routeNumber", bus.getRouteNumber());
                response.put("originCity", bus.getOriginCity());
                response.put("destinationCity", bus.getDestinationCity());
                response.put("active", bus.isActive());
                // Include middle stops
                if (bus.getStops() != null && !bus.getStops().isEmpty()) {
                    List<String> stopNames = bus.getStops().stream()
                            .map(RouteStop::getCity)
                            .toList();
                    response.put("stops", stopNames);
                }
                return ResponseEntity.ok(response);
            } else {
                return ResponseEntity.status(HttpStatus.NOT_FOUND).body(Map.of("error", "No bus registered for this owner."));
            }
        } catch (Exception e) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN).body(Map.of("error", "Authentication failed: " + e.getMessage()));
        }
    }

    @PostMapping("/register")
    public ResponseEntity<?> registerBus(
            @RequestHeader(value = "Authorization", required = false) String authorizationHeader,
            @RequestBody Map<String, Object> payload) {

        try {
            if (authorizationHeader == null || !authorizationHeader.startsWith("Bearer ")) {
                return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                        .body(Map.of("error", "Access Denied: Missing authentication token."));
            }
            String idToken = authorizationHeader.substring(7);
            FirebaseToken decodedToken = FirebaseAuth.getInstance().verifyIdToken(idToken);
            String ownerUid = decodedToken.getUid();
            String ownerEmail = decodedToken.getEmail();

            Owner owner = ownerRepository.findById(ownerUid)
                    .orElseGet(() -> ownerRepository.save(new Owner(ownerUid, ownerEmail)));

            Optional<Bus> existingBus = busRepository.findByOwnerFirebaseUid(ownerUid);
            if (existingBus.isPresent()) {
                return ResponseEntity.status(HttpStatus.BAD_REQUEST)
                        .body(Map.of("error", "Registration Rejected: Each owner account is limited to exactly one bus."));
            }

            String plateNumber = String.valueOf(payload.getOrDefault("plateNumber", ""));
            String originCity = String.valueOf(payload.getOrDefault("originCity", ""));
            String destinationCity = String.valueOf(payload.getOrDefault("destinationCity", ""));
            String routeNumber = payload.containsKey("routeNumber") ? String.valueOf(payload.get("routeNumber")) : "Unknown";

            // Parse middle cities/stops from payload
            List<RouteStop> stops = new ArrayList<>();
            if (payload.containsKey("stops")) {
                Object stopsObj = payload.get("stops");
                if (stopsObj instanceof List) {
                    List<?> stopsList = (List<?>) stopsObj;
                    for (int i = 0; i < stopsList.size(); i++) {
                        Object stopObj = stopsList.get(i);
                        // Updated the cast to Map<String, Object> to fix the capture error
                        String cityName = (stopObj instanceof Map)
                                ? String.valueOf(((Map<String, Object>) stopObj).getOrDefault("name", stopObj))
                                : String.valueOf(stopObj);

                        if (!cityName.isEmpty()) {
                            // Try to get coordinates for this city
                            var coords = routeService.getCityCoordinates(cityName);
                            stops.add(new RouteStop(
                                    cityName,
                                    coords != null ? coords.latitude() : 0,
                                    coords != null ? coords.longitude() : 0,
                                    i + 1 // orderIndex: origin is 0, middle stops start at 1
                            ));
                        }
                    }
                }
            }

            String busId = "LIVE-" + UUID.randomUUID().toString().substring(0, 8);
            String routeId = "dynamic-" + UUID.randomUUID().toString().substring(0, 8);

            Route route = routeService.createDynamicRoute(routeId, originCity, destinationCity);
            if (route != null) {
                route.setName(originCity + " to " + destinationCity);
            }

            Bus bus = new Bus();
            bus.setId(busId);
            bus.setPlateNumber(plateNumber);
            bus.setRouteId(routeId);
            bus.setRouteNumber(routeNumber);
            bus.setOriginCity(originCity);
            bus.setDestinationCity(destinationCity);
            bus.setActive(true);
            bus.setOwner(owner);
            bus.setStops(stops);

            var originCoords = routeService.getCityCoordinates(originCity);
            if (originCoords != null) {
                bus.setLatitude(originCoords.latitude());
                bus.setLongitude(originCoords.longitude());
            }

            busRepository.save(bus);
            simulationService.registerLiveBus(busId, plateNumber, routeId, ownerUid);

            if (originCoords != null) {
                simulationService.updateLiveBusLocation(busId, originCoords.latitude(), originCoords.longitude(), 0.0, 0.0);
            }

            Map<String, Object> response = new HashMap<>();
            response.put("busId", busId);
            response.put("routeId", routeId);
            response.put("plateNumber", plateNumber);
            response.put("routeNumber", routeNumber);
            response.put("originCity", originCity);
            response.put("destinationCity", destinationCity);
            if (!stops.isEmpty()) {
                response.put("stops", stops.stream().map(RouteStop::getCity).toList());
            }
            response.put("active", true);
            return ResponseEntity.ok(response);

        } catch (Exception e) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN)
                    .body(Map.of("error", "Authentication failed: " + e.getMessage()));
        }
    }

    @PutMapping("/{id}/toggle-active")
    public ResponseEntity<?> toggleActiveStatus(
            @PathVariable String id,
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
                return ResponseEntity.status(HttpStatus.NOT_FOUND)
                        .body(Map.of("error", "Target bus record not found."));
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
                simulationService.registerLiveBus(id, bus.getPlateNumber(), bus.getRouteId(), ownerUid);
                simulationService.updateLiveBusLocation(id, bus.getLatitude(), bus.getLongitude(), 0.0, 0.0);
            }

            return ResponseEntity.ok(Map.of("status", "updated", "active", activeState));
        } catch (Exception e) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN).body(Map.of("error", "Auth failed: " + e.getMessage()));
        }
    }

    @PostMapping("/{id}/location")
    public ResponseEntity<?> updateLocation(
            @PathVariable String id,
            @RequestHeader(value = "Authorization", required = false) String authorizationHeader,
            @RequestBody Map<String, Object> payload) {

        // Verify authentication
        if (authorizationHeader == null || !authorizationHeader.startsWith("Bearer ")) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(Map.of("error", "Access Denied"));
        }
        String idToken = authorizationHeader.substring(7);
        FirebaseToken decodedToken;
        try {
            decodedToken = FirebaseAuth.getInstance().verifyIdToken(idToken);
        } catch (Exception e) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN).body(Map.of("error", "Authentication failed: " + e.getMessage()));
        }
        String ownerUid = decodedToken.getUid();

        Optional<Bus> busOptional = busRepository.findById(id);
        if (busOptional.isEmpty()) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND)
                    .body(Map.of("error", "Target bus record not found."));
        }

        Bus bus = busOptional.get();

        // Verify ownership
        if (!bus.getOwner().getFirebaseUid().equals(ownerUid)) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN).body(Map.of("error", "Unauthorized access."));
        }

        if (!bus.isActive()) {
            return ResponseEntity.status(HttpStatus.BAD_REQUEST)
                    .body(Map.of("error", "Location sharing turned off for this bus."));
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
    public ResponseEntity<?> removeBus(
            @PathVariable String id,
            @RequestHeader(value = "Authorization", required = false) String authorizationHeader) {

        System.out.println("========== 🛑 [BACKEND DELETE REQUEST START] ==========");
        System.out.println("🔍 [Delete Request] Target Bus ID: " + id);

        try {
            if (authorizationHeader == null || !authorizationHeader.startsWith("Bearer ")) {
                return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(Map.of("error", "Access Denied"));
            }
            String idToken = authorizationHeader.substring(7);
            FirebaseToken decodedToken = FirebaseAuth.getInstance().verifyIdToken(idToken);
            String ownerUid = decodedToken.getUid();

            Optional<Bus> busOptional = busRepository.findById(id);

            if (busOptional.isPresent()) {
                Bus databaseBus = busOptional.get();

                if (!databaseBus.getOwner().getFirebaseUid().equals(ownerUid)) {
                    return ResponseEntity.status(HttpStatus.FORBIDDEN).body(Map.of("error", "Unauthorized to delete this bus."));
                }

                System.out.println("✅ [Delete Request] Found bus in DB. Cleaning up side services...");

                routeService.removeRoute(databaseBus.getRouteId());
                simulationService.removeBus(id);

                // Unlink bidirectional relationship so Hibernate can safely delete the bus record
                Owner busOwner = databaseBus.getOwner();
                if (busOwner != null) {
                    busOwner.setBus(null);
                }

                System.out.println("🔄 [Delete Request] Executing explicit delete and forced database flush...");

                busRepository.delete(databaseBus);
                busRepository.flush();

                boolean stillExists = busRepository.existsById(id);
                System.out.println("❓ [Delete Request] Post-deletion verification check, Does row still exist? " + stillExists);
                System.out.println("========== 🛑 [BACKEND DELETE REQUEST END] ==========");

                return ResponseEntity.ok(Map.of("status", "removed"));
            }

            System.out.println("⚠️ [Delete Request] Target Bus ID '" + id + "' was not found.");
            System.out.println("========== 🛑 [BACKEND DELETE REQUEST END] ==========");
            return ResponseEntity.status(HttpStatus.NOT_FOUND)
                    .body(Map.of("error", "Unable to delete: target bus does not exist."));

        } catch (Exception e) {
            System.err.println("💥 [Delete Request] CRITICAL EXCEPTION THROWN DURING DELETION:");
            e.printStackTrace();
            System.out.println("========== 🛑 [BACKEND DELETE REQUEST END] ==========");
            return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                    .body(Map.of("error", "Database deletion failed: " + e.getMessage()));
        }
    }
}