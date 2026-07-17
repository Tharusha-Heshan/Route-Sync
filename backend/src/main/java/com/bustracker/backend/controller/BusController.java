package com.bustracker.backend.controller;

import com.bustracker.backend.model.Bus;
import com.bustracker.backend.model.Owner;
import com.bustracker.backend.model.Route;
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
                response.put("active", bus.isActive());
                if (route != null) {
                    String[] cities = route.getName().split(" (to|→) ");
                    if (cities.length == 2) {
                        response.put("originCity", cities[0].trim());
                        response.put("destinationCity", cities[1].trim());
                    }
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

            var originCoords = routeService.getCityCoordinates(originCity);
            if (originCoords != null) {
                bus.setLatitude(originCoords.latitude());
                bus.setLongitude(originCoords.longitude());
            }

            busRepository.save(bus);
            simulationService.registerLiveBus(busId, plateNumber, routeId);

            if (originCoords != null) {
                simulationService.updateLiveBusLocation(busId, originCoords.latitude(), originCoords.longitude(), 0.0, 0.0);
            }

            Map<String, Object> response = new HashMap<>();
            response.put("busId", busId);
            response.put("routeId", routeId);
            response.put("plateNumber", plateNumber);
            response.put("originCity", originCity);
            response.put("destinationCity", destinationCity);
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
                simulationService.registerLiveBus(id, bus.getPlateNumber(), bus.getRouteId());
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
            @RequestBody Map<String, Object> payload) {

        Optional<Bus> busOptional = busRepository.findById(id);
        if (busOptional.isEmpty()) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND)
                    .body(Map.of("error", "Target bus record not found."));
        }

        Bus bus = busOptional.get();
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