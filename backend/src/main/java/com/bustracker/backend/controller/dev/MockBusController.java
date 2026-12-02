package com.bustracker.backend.controller.dev;

import com.bustracker.backend.service.mock.MockBusSeeder;
import com.bustracker.backend.service.mock.MockBusSimulationWorker;

import com.bustracker.backend.entity.Bus;
import com.bustracker.backend.entity.Owner;
import com.bustracker.backend.entity.RouteLocation;
import com.bustracker.backend.entity.RouteWaypoint;
import com.bustracker.backend.repository.BusRepository;
import com.bustracker.backend.repository.OwnerRepository;
import com.bustracker.backend.service.transit.TransitGraphService;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.Data;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.util.*;

@RestController
@RequestMapping("/api/dev/mock-buses")
@CrossOrigin(origins = "*")
public class MockBusController {

    private static final Logger log = LoggerFactory.getLogger(MockBusController.class);

    private final MockBusSimulationWorker simulationWorker;
    private final MockBusSeeder seeder;
    private final BusRepository busRepository;
    private final OwnerRepository ownerRepository;
    private final TransitGraphService transitGraphService;
    private final ObjectMapper objectMapper;

    public MockBusController(MockBusSimulationWorker simulationWorker,
                              MockBusSeeder seeder,
                              BusRepository busRepository,
                              OwnerRepository ownerRepository,
                              TransitGraphService transitGraphService) {
        this.simulationWorker = simulationWorker;
        this.seeder = seeder;
        this.busRepository = busRepository;
        this.ownerRepository = ownerRepository;
        this.transitGraphService = transitGraphService;
        this.objectMapper = new ObjectMapper();
    }

    @GetMapping("/status")
    public ResponseEntity<Map<String, Object>> getStatus() {
        return ResponseEntity.ok(Map.of(
                "simulationEnabled", simulationWorker.isSimulationEnabled(),
                "activeMockBuses", simulationWorker.getActiveMockCount()
        ));
    }

    @PostMapping("/toggle")
    public ResponseEntity<Map<String, Object>> toggleSimulation(@RequestParam(required = false) Boolean enabled) {
        boolean nextState = enabled != null ? enabled : !simulationWorker.isSimulationEnabled();
        simulationWorker.setSimulationEnabled(nextState);
        return ResponseEntity.ok(Map.of(
                "simulationEnabled", simulationWorker.isSimulationEnabled(),
                "activeMockBuses", simulationWorker.getActiveMockCount()
        ));
    }

    @PostMapping("/reseed")
    public ResponseEntity<Map<String, String>> reseed() {
        seeder.reseed();
        simulationWorker.reloadMockBuses();
        return ResponseEntity.ok(Map.of("status", "reseeding and reload completed"));
    }

    @GetMapping
    public ResponseEntity<List<Bus>> listMockBuses() {
        return ResponseEntity.ok(busRepository.findAll());
    }

    /**
     * Road route for the studio preview when the browser's Google Routes call fails.
     * Uses the seeder's chain: Google Routes (server key) -> public OSRM -> straight interpolation.
     */
    @PostMapping("/route-preview")
    public ResponseEntity<?> previewRoute(@RequestBody CreateMockBusRequest request) {
        if (request.getOriginLocation() == null || request.getDestinationLocation() == null) {
            return ResponseEntity.badRequest().body(Map.of("error", "Origin and destination locations are required"));
        }
        String encoded = seeder.fetchOrFallbackPolyline(
                toRouteLocation(request.getOriginLocation()),
                toRouteWaypoints(request.getWaypoints()),
                toRouteLocation(request.getDestinationLocation()));
        if (encoded == null || encoded.isBlank()) {
            return ResponseEntity.status(502).body(Map.of("error", "Could not compute a road route"));
        }
        return ResponseEntity.ok(Map.of("encodedPolyline", encoded));
    }

    private static RouteLocation toRouteLocation(LocationDto dto) {
        return new RouteLocation(dto.getPlaceId(), dto.getPlaceName(), dto.getCityName(), dto.getLatitude(), dto.getLongitude());
    }

    private static List<RouteWaypoint> toRouteWaypoints(List<WaypointDto> dtos) {
        List<RouteWaypoint> out = new ArrayList<>();
        if (dtos == null) return out;
        for (int i = 0; i < dtos.size(); i++) {
            WaypointDto wp = dtos.get(i);
            if (wp != null && wp.getLocation() != null) {
                out.add(new RouteWaypoint(toRouteLocation(wp.getLocation()), i + 1));
            }
        }
        return out;
    }

    /** Coordinates of origin, waypoints and destination, used to tell whether a route's geometry changed. */
    private static String routeGeometryKey(Bus bus) {
        StringBuilder sb = new StringBuilder();
        if (bus.getOriginLocation() != null) {
            sb.append(bus.getOriginLocation().getLatitude()).append(',').append(bus.getOriginLocation().getLongitude());
        }
        if (bus.getWaypoints() != null) {
            bus.getWaypoints().stream()
                    .filter(w -> w.getLocation() != null)
                    .sorted(Comparator.comparingInt(RouteWaypoint::getOrderIndex))
                    .forEach(w -> sb.append('|').append(w.getLocation().getLatitude()).append(',').append(w.getLocation().getLongitude()));
        }
        if (bus.getDestinationLocation() != null) {
            sb.append('>').append(bus.getDestinationLocation().getLatitude()).append(',').append(bus.getDestinationLocation().getLongitude());
        }
        return sb.toString();
    }

    @PostMapping
    public ResponseEntity<?> createMockBus(@RequestBody CreateMockBusRequest request) {
        if (request.getRouteNumber() == null || request.getRouteNumber().isBlank()) {
            return ResponseEntity.badRequest().body(Map.of("error", "Route number is required"));
        }
        if (request.getOriginLocation() == null || request.getDestinationLocation() == null) {
            return ResponseEntity.badRequest().body(Map.of("error", "Origin and destination locations are required"));
        }

        String routeNo = request.getRouteNumber().trim();
        String busId = "MOCK-BUS-" + routeNo + "-" + UUID.randomUUID().toString().substring(0, 4).toUpperCase();

        String ownerId = "mock-owner-" + busId;
        Owner owner = ownerRepository.findById(ownerId).orElseGet(() ->
                ownerRepository.save(new Owner(ownerId, "dev-" + busId.toLowerCase() + "@mock.bus")));

        RouteLocation origin = new RouteLocation(
                request.getOriginLocation().getPlaceId() != null ? request.getOriginLocation().getPlaceId() : "origin-" + busId,
                request.getOriginLocation().getPlaceName() != null ? request.getOriginLocation().getPlaceName() : request.getOriginCity(),
                request.getOriginCity() != null && !request.getOriginCity().isBlank() ? request.getOriginCity() : request.getOriginLocation().getCityName(),
                request.getOriginLocation().getLatitude(),
                request.getOriginLocation().getLongitude()
        );

        RouteLocation destination = new RouteLocation(
                request.getDestinationLocation().getPlaceId() != null ? request.getDestinationLocation().getPlaceId() : "dest-" + busId,
                request.getDestinationLocation().getPlaceName() != null ? request.getDestinationLocation().getPlaceName() : request.getDestinationCity(),
                request.getDestinationCity() != null && !request.getDestinationCity().isBlank() ? request.getDestinationCity() : request.getDestinationLocation().getCityName(),
                request.getDestinationLocation().getLatitude(),
                request.getDestinationLocation().getLongitude()
        );

        List<RouteWaypoint> waypoints = new ArrayList<>();
        if (request.getWaypoints() != null) {
            for (int i = 0; i < request.getWaypoints().size(); i++) {
                WaypointDto wpDto = request.getWaypoints().get(i);
                if (wpDto.getLocation() != null) {
                    RouteLocation wpLoc = new RouteLocation(
                            wpDto.getLocation().getPlaceId() != null ? wpDto.getLocation().getPlaceId() : "wp-" + busId + "-" + i,
                            wpDto.getLocation().getPlaceName(),
                            wpDto.getLocation().getCityName(),
                            wpDto.getLocation().getLatitude(),
                            wpDto.getLocation().getLongitude()
                    );
                    waypoints.add(new RouteWaypoint(wpLoc, wpDto.getOrderIndex() > 0 ? wpDto.getOrderIndex() : i + 1));
                }
            }
        }

        String plate = request.getPlateNumber() != null && !request.getPlateNumber().isBlank()
                ? request.getPlateNumber().trim()
                : "NC-" + (1000 + (int)(Math.random() * 9000));

        String busType = request.getBusType() != null && !request.getBusType().isBlank()
                ? request.getBusType().trim()
                : "AC Luxury";

        Bus bus = new Bus();
        bus.setId(busId);
        bus.setPlateNumber(plate);
        bus.setRouteNumber(routeNo);
        bus.setBusType(busType);
        bus.setOriginLocation(origin);
        bus.setDestinationLocation(destination);
        bus.setWaypoints(waypoints);
        bus.setActive(true);
        bus.setTravelDirection("FORWARD");
        bus.setOwner(owner);

        if (request.getRoutePolyline() != null && !request.getRoutePolyline().isBlank()) {
            bus.setRoutePolyline(request.getRoutePolyline());
            if (request.getH3Cells() != null && !request.getH3Cells().isEmpty()) {
                try {
                    bus.setH3Cells(objectMapper.writeValueAsString(request.getH3Cells()));
                } catch (Exception ignored) {}
            }
        } else {
            // The browser couldn't compute the road route; do it here so the bus is never saved without one.
            // Any h3Cells sent alongside were not derived from a road path, so let the graph derive them.
            log.info("Mock bus {} created without a route polyline; computing it server-side.", busId);
            bus.setRoutePolyline(seeder.fetchOrFallbackPolyline(origin, waypoints, destination));
        }

        Bus saved = busRepository.save(bus);

        // Invalidate and index in transit routing graph
        transitGraphService.addOrUpdateBusRoute(saved);

        // Inject into live WebSocket GPS simulation worker
        simulationWorker.registerMockBusInSimulation(saved);

        return ResponseEntity.ok(saved);
    }

    @PutMapping("/{id}")
    @org.springframework.transaction.annotation.Transactional
    public ResponseEntity<?> updateMockBus(@PathVariable String id, @RequestBody CreateMockBusRequest request) {
        if (id == null) {
            return ResponseEntity.badRequest().body(Map.of("error", "Bus ID is required"));
        }
        Optional<Bus> optionalBus = busRepository.findById(id);
        if (optionalBus.isEmpty()) {
            return ResponseEntity.status(404).body(Map.of("error", "Bus not found: " + id));
        }

        Bus bus = optionalBus.get();
        String geometryBefore = routeGeometryKey(bus);

        if (request.getRouteNumber() != null && !request.getRouteNumber().isBlank()) {
            bus.setRouteNumber(request.getRouteNumber().trim());
        }
        if (request.getPlateNumber() != null && !request.getPlateNumber().isBlank()) {
            bus.setPlateNumber(request.getPlateNumber().trim());
        }
        if (request.getBusType() != null && !request.getBusType().isBlank()) {
            bus.setBusType(request.getBusType().trim());
        }

        if (request.getOriginLocation() != null) {
            bus.setOriginLocation(new RouteLocation(
                    request.getOriginLocation().getPlaceId() != null ? request.getOriginLocation().getPlaceId() : "origin-" + bus.getId(),
                    request.getOriginLocation().getPlaceName() != null ? request.getOriginLocation().getPlaceName() : request.getOriginCity(),
                    request.getOriginCity() != null && !request.getOriginCity().isBlank() ? request.getOriginCity() : request.getOriginLocation().getCityName(),
                    request.getOriginLocation().getLatitude(),
                    request.getOriginLocation().getLongitude()
            ));
        }

        if (request.getDestinationLocation() != null) {
            bus.setDestinationLocation(new RouteLocation(
                    request.getDestinationLocation().getPlaceId() != null ? request.getDestinationLocation().getPlaceId() : "dest-" + bus.getId(),
                    request.getDestinationLocation().getPlaceName() != null ? request.getDestinationLocation().getPlaceName() : request.getDestinationCity(),
                    request.getDestinationCity() != null && !request.getDestinationCity().isBlank() ? request.getDestinationCity() : request.getDestinationLocation().getCityName(),
                    request.getDestinationLocation().getLatitude(),
                    request.getDestinationLocation().getLongitude()
            ));
        }

        if (request.getWaypoints() != null) {
            List<RouteWaypoint> waypoints = new ArrayList<>();
            for (int i = 0; i < request.getWaypoints().size(); i++) {
                WaypointDto wpDto = request.getWaypoints().get(i);
                if (wpDto.getLocation() != null) {
                    RouteLocation wpLoc = new RouteLocation(
                            wpDto.getLocation().getPlaceId() != null ? wpDto.getLocation().getPlaceId() : "wp-" + bus.getId() + "-" + i,
                            wpDto.getLocation().getPlaceName(),
                            wpDto.getLocation().getCityName(),
                            wpDto.getLocation().getLatitude(),
                            wpDto.getLocation().getLongitude()
                    );
                    waypoints.add(new RouteWaypoint(wpLoc, wpDto.getOrderIndex() > 0 ? wpDto.getOrderIndex() : i + 1));
                }
            }
            bus.setWaypoints(waypoints);
        }

        boolean geometryChanged = !geometryBefore.equals(routeGeometryKey(bus));
        boolean hasNewPolyline = request.getRoutePolyline() != null && !request.getRoutePolyline().isBlank();
        boolean missingPolyline = bus.getRoutePolyline() == null || bus.getRoutePolyline().isBlank();

        if (hasNewPolyline) {
            bus.setRoutePolyline(request.getRoutePolyline());
            if (request.getH3Cells() != null && !request.getH3Cells().isEmpty()) {
                try {
                    bus.setH3Cells(objectMapper.writeValueAsString(request.getH3Cells()));
                } catch (Exception ignored) {}
            }
        } else if (geometryChanged || missingPolyline) {
            // No road path from the browser, but the stops changed (or the bus never had a path):
            // compute it here and let the graph re-derive the H3 cells from it.
            log.info("Mock bus {} saved without a route polyline; computing it server-side.", bus.getId());
            bus.setRoutePolyline(seeder.fetchOrFallbackPolyline(
                    bus.getOriginLocation(), bus.getWaypoints(), bus.getDestinationLocation()));
            bus.setH3Cells(null);
        }

        if (request.getActive() != null) {
            bus.setActive(request.getActive());
        }

        if (request.getTravelDirection() != null && !request.getTravelDirection().isBlank()) {
            bus.setTravelDirection(request.getTravelDirection());
        }

        Bus saved = busRepository.save(bus);

        // Invalidate and re-index in transit graph
        transitGraphService.addOrUpdateBusRoute(saved);

        // Update live simulation state
        if (saved.isActive() && saved.isMock()) {
            simulationWorker.unregisterMockBus(saved.getId());
            simulationWorker.registerMockBusInSimulation(saved);
        } else {
            simulationWorker.unregisterMockBus(saved.getId());
        }

        log.info("Updated mock bus [{}] (Route {}, active={})", saved.getId(), saved.getRouteNumber(), saved.isActive());
        return ResponseEntity.ok(saved);
    }

    @PatchMapping("/{id}/toggle-status")
    @org.springframework.transaction.annotation.Transactional
    public ResponseEntity<?> toggleBusStatus(@PathVariable String id) {
        Optional<Bus> optionalBus = busRepository.findById(id);
        if (optionalBus.isEmpty()) {
            return ResponseEntity.status(404).body(Map.of("error", "Bus not found: " + id));
        }

        Bus bus = optionalBus.get();
        boolean newStatus = !bus.isActive();
        bus.setActive(newStatus);
        Bus saved = busRepository.save(bus);

        // Update transit graph
        transitGraphService.addOrUpdateBusRoute(saved);

        // Update simulation worker
        if (newStatus && saved.isMock()) {
            simulationWorker.registerMockBusInSimulation(saved);
        } else {
            simulationWorker.unregisterMockBus(saved.getId());
        }

        log.info("Toggled bus [{}] status to active={}", bus.getId(), newStatus);
        return ResponseEntity.ok(saved);
    }

    @PostMapping("/{id}/reverse")
    @org.springframework.transaction.annotation.Transactional
    public ResponseEntity<?> reverseBusRoute(@PathVariable String id) {
        Optional<Bus> optionalBus = busRepository.findById(id);
        if (optionalBus.isEmpty()) {
            return ResponseEntity.status(404).body(Map.of("error", "Bus not found: " + id));
        }

        Bus bus = optionalBus.get();

        // Flip travel direction between FORWARD and REVERSE (preserving the registered corridor structure)
        String newDir = "REVERSE".equalsIgnoreCase(bus.getTravelDirection()) ? "FORWARD" : "REVERSE";
        bus.setTravelDirection(newDir);

        Bus saved = busRepository.save(bus);

        // Update transit graph with new travel direction
        transitGraphService.addOrUpdateBusRoute(saved);

        // Restart simulation along new direction
        if (saved.isActive() && saved.isMock()) {
            simulationWorker.unregisterMockBus(saved.getId());
            simulationWorker.registerMockBusInSimulation(saved);
        }

        log.info("Flipped travel direction for bus [{}] -> new direction: {}", bus.getId(), newDir);
        return ResponseEntity.ok(saved);
    }

    @DeleteMapping("/{id}")
    @org.springframework.transaction.annotation.Transactional
    public ResponseEntity<?> deleteMockBus(@PathVariable String id) {
        if (id == null || !id.startsWith("MOCK-BUS-")) {
            return ResponseEntity.badRequest().body(Map.of("error", "Invalid mock bus ID"));
        }

        simulationWorker.unregisterMockBus(id);
        transitGraphService.removeBus(id);

        int deleted = busRepository.deleteBusDirectly(id);
        log.info("deleteMockBus: deleteBusDirectly returned {} for ID {}", deleted, id);

        return ResponseEntity.ok(Map.of("status", "Mock bus deleted", "id", id));
    }

    @Data
    public static class LocationDto {
        private String placeId;
        private String placeName;
        private String cityName;
        private double latitude;
        private double longitude;
    }

    @Data
    public static class WaypointDto {
        private LocationDto location;
        private int orderIndex;
    }

    @Data
    public static class CreateMockBusRequest {
        private String routeNumber;
        private String plateNumber;
        private String busType;
        private String originCity;
        private String destinationCity;
        private LocationDto originLocation;
        private LocationDto destinationLocation;
        private List<WaypointDto> waypoints;
        private String routePolyline;
        private List<String> h3Cells;
        private Boolean active;
        private String travelDirection;
    }
}
