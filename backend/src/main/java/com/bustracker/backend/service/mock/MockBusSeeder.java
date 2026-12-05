package com.bustracker.backend.service.mock;

import com.bustracker.backend.cluster.ClusterLock;
import com.bustracker.backend.entity.Bus;
import com.bustracker.backend.entity.Owner;
import com.bustracker.backend.entity.RouteLocation;
import com.bustracker.backend.entity.RouteWaypoint;
import com.bustracker.backend.repository.BusRepository;
import com.bustracker.backend.repository.OwnerRepository;
import com.bustracker.backend.service.bus.BusSimulationService;
import com.bustracker.backend.service.route.RoadRouteService;
import com.bustracker.backend.service.transit.TransitGraphService;
import com.bustracker.backend.util.PolylineDecoder;
import com.bustracker.backend.util.PolylineDecoder.LatLng;
import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.CommandLineRunner;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.io.IOException;
import java.io.InputStream;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/**
 * Seeds the demo buses from {@code demo-routes.json} so a fresh deployment has buses running across the
 * country. Bus ids start with {@code MOCK-BUS-} ({@link Bus#isMock()}); demo buses no longer in the file are
 * removed. Road paths come from {@link RoadRouteService} once per route and are reused on later starts while
 * the stops are unchanged, so restarts cost no routing calls. When several backend instances start together,
 * only the one that takes the Redis lock {@value #SEED_LOCK} seeds; the others pick the buses up from the
 * database and the route events it publishes.
 */
@Component
public class MockBusSeeder implements CommandLineRunner {

    private static final Logger log = LoggerFactory.getLogger(MockBusSeeder.class);
    private static final String DATA_FILE = "demo-routes.json";
    private static final String OWNER_PREFIX = "mock-owner-";
    static final String SEED_LOCK = "mock-seed:lock";
    private static final Duration SEED_LOCK_TTL = Duration.ofMinutes(10);

    private final BusRepository busRepository;
    private final OwnerRepository ownerRepository;
    private final RoadRouteService roadRouteService;
    private final TransitGraphService transitGraphService;
    private final BusSimulationService simulationService;
    private final ClusterLock clusterLock;

    @Value("${app.mock-buses.enabled:true}")
    private boolean mockBusesEnabled;

    public MockBusSeeder(BusRepository busRepository,
                         OwnerRepository ownerRepository,
                         RoadRouteService roadRouteService,
                         TransitGraphService transitGraphService,
                         BusSimulationService simulationService,
                         ClusterLock clusterLock) {
        this.busRepository = busRepository;
        this.ownerRepository = ownerRepository;
        this.roadRouteService = roadRouteService;
        this.transitGraphService = transitGraphService;
        this.simulationService = simulationService;
        this.clusterLock = clusterLock;
    }

    // ---------------------------------------------------------------------------------------------
    // Seed file model
    // ---------------------------------------------------------------------------------------------

    record DemoData(List<DemoRoute> routes) {}

    record DemoRoute(String routeNumber, List<DemoStop> stops, List<DemoBus> buses) {}

    record DemoStop(String name, String city, double lat, double lng) {}

    record DemoBus(String id, String plate, String busType, String direction) {}

    // ---------------------------------------------------------------------------------------------
    // Seeding
    // ---------------------------------------------------------------------------------------------

    @Override
    @Transactional
    public void run(String... args) {
        if (!mockBusesEnabled) {
            log.info("Demo bus seeding is disabled by app.mock-buses.enabled=false");
            return;
        }
        if (!clusterLock.acquireOrRenew(SEED_LOCK, SEED_LOCK_TTL)) {
            log.info("Another instance is seeding the demo buses; skipping");
            return;
        }
        // Released once the seeding transaction has finished, so no other instance seeds over it.
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override
            public void afterCompletion(int status) {
                clusterLock.release(SEED_LOCK);
            }
        });

        DemoData data = loadData();
        if (data == null || data.routes() == null) return;

        List<DemoRoute> routes = new ArrayList<>();
        Set<String> keep = new HashSet<>();
        for (DemoRoute route : data.routes()) {
            if (route.stops() == null || route.stops().size() < 2 || route.buses() == null) {
                log.warn("Skipping demo route {}: needs at least two stops and one bus", route.routeNumber());
                continue;
            }
            routes.add(route);
            route.buses().forEach(b -> keep.add(b.id()));
        }

        // First, so a retired bus's plate is free before a new bus takes it (plates are unique).
        removeRetiredDemoBuses(keep);
        busRepository.flush();

        routes.forEach(this::seedRoute);

        // Index the demo buses into the transit graph (it was built from the DB before seeding)
        for (String id : keep) {
            busRepository.findById(id).ifPresent(transitGraphService::addOrUpdateBusRoute);
        }
        log.info("Demo buses ready: {} buses on {} routes", keep.size(), data.routes().size());
    }

    private DemoData loadData() {
        try (InputStream in = MockBusSeeder.class.getClassLoader().getResourceAsStream(DATA_FILE)) {
            if (in == null) {
                log.warn("{} not found, no demo buses seeded", DATA_FILE);
                return null;
            }
            return new ObjectMapper()
                    .configure(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES, false)
                    .readValue(in, DemoData.class);
        } catch (IOException e) {
            log.error("Could not read {}: {}", DATA_FILE, e.getMessage());
            return null;
        }
    }

    private void seedRoute(DemoRoute route) {
        String polyline = findReusablePolyline(route);
        if (polyline == null) {
            polyline = computePolyline(route);
        }

        for (DemoBus spec : route.buses()) {
            if (spec.id() == null || !spec.id().startsWith("MOCK-BUS-")) {
                log.warn("Skipping demo bus {}: ids must start with MOCK-BUS-", spec.id());
                continue;
            }
            String ownerId = OWNER_PREFIX + spec.id().substring("MOCK-BUS-".length()).toLowerCase();
            Owner owner = ownerRepository.findById(ownerId)
                    .orElseGet(() -> ownerRepository.save(new Owner(ownerId, ownerId + "@demo.bus")));

            Bus bus = busRepository.findById(spec.id()).orElseGet(() -> {
                Bus created = new Bus();
                created.setId(spec.id());
                created.setTravelDirection(spec.direction());
                return created;
            });

            bus.setPlateNumber(spec.plate());
            bus.setRouteNumber(route.routeNumber());
            bus.setBusType(spec.busType());
            bus.setOriginLocation(origin(route));
            bus.setDestinationLocation(destination(route));
            // Mutate the managed collection instead of replacing it so Hibernate rewrites the rows cleanly.
            if (bus.getWaypoints() == null) {
                bus.setWaypoints(waypoints(route));
            } else {
                bus.getWaypoints().clear();
                bus.getWaypoints().addAll(waypoints(route));
            }
            bus.setActive(true);
            bus.setNextDepartureTime(null);
            bus.setNextTripDirection(null);
            if (bus.getTravelDirection() == null || bus.getTravelDirection().isBlank()) {
                bus.setTravelDirection(spec.direction());
            }
            if (!polyline.equals(bus.getRoutePolyline())) {
                bus.setRoutePolyline(polyline);
                bus.setH3Cells(null); // stale for the new road path; the graph derives them again
            }
            bus.setOwner(owner);
            busRepository.save(bus);
        }
        log.info("Seeded demo route {} with {} buses", route.routeNumber(), route.buses().size());
    }

    /** Deletes demo buses (and their demo owners) that are no longer in the seed file. */
    private void removeRetiredDemoBuses(Set<String> keep) {
        for (Bus bus : busRepository.findAll()) {
            if (!bus.isMock() || keep.contains(bus.getId())) continue;
            transitGraphService.removeBus(bus.getId());
            simulationService.removeBus(bus.getId());
            Owner owner = bus.getOwner();
            if (owner != null) owner.setBus(null);
            busRepository.delete(bus);
            if (owner != null && owner.getFirebaseUid() != null && owner.getFirebaseUid().startsWith(OWNER_PREFIX)) {
                ownerRepository.delete(owner);
            }
            log.info("Removed retired demo bus {}", bus.getId());
        }
    }

    // ---------------------------------------------------------------------------------------------
    // Stops and road path
    // ---------------------------------------------------------------------------------------------

    private static RouteLocation location(DemoRoute route, int index) {
        DemoStop s = route.stops().get(index);
        return new RouteLocation("demo-" + route.routeNumber().toLowerCase() + "-" + index, s.name(), s.city(), s.lat(), s.lng());
    }

    private static RouteLocation origin(DemoRoute route) {
        return location(route, 0);
    }

    private static RouteLocation destination(DemoRoute route) {
        return location(route, route.stops().size() - 1);
    }

    private static List<RouteWaypoint> waypoints(DemoRoute route) {
        List<RouteWaypoint> list = new ArrayList<>();
        for (int i = 1; i < route.stops().size() - 1; i++) {
            list.add(new RouteWaypoint(location(route, i), i));
        }
        return list;
    }

    private static List<RouteLocation> allStops(DemoRoute route) {
        List<RouteLocation> stops = new ArrayList<>();
        for (int i = 0; i < route.stops().size(); i++) stops.add(location(route, i));
        return stops;
    }

    /** A stored polyline from any bus of this route whose stops are unchanged. */
    private String findReusablePolyline(DemoRoute route) {
        List<RouteLocation> wanted = allStops(route);
        for (DemoBus spec : route.buses()) {
            Bus existing = busRepository.findById(spec.id()).orElse(null);
            if (existing == null) continue;
            String poly = existing.getRoutePolyline();
            if (poly == null || poly.isBlank()) continue;
            if (sameStops(existing, wanted)) return poly;
        }
        return null;
    }

    private static boolean sameStops(Bus bus, List<RouteLocation> wanted) {
        List<RouteLocation> have = new ArrayList<>();
        have.add(bus.getOriginLocation());
        if (bus.getWaypoints() != null) {
            bus.getWaypoints().stream()
                    .sorted(Comparator.comparingInt(RouteWaypoint::getOrderIndex))
                    .forEach(w -> have.add(w.getLocation()));
        }
        have.add(bus.getDestinationLocation());
        if (have.size() != wanted.size()) return false;
        for (int i = 0; i < have.size(); i++) {
            if (!samePoint(have.get(i), wanted.get(i))) return false;
        }
        return true;
    }

    private static boolean samePoint(RouteLocation a, RouteLocation b) {
        if (a == null || b == null) return false;
        return Math.abs(a.getLatitude() - b.getLatitude()) < 1e-6 && Math.abs(a.getLongitude() - b.getLongitude()) < 1e-6;
    }

    /** Road path from Google Routes, then OSRM; a straight-line path between the stops as a last resort. */
    private String computePolyline(DemoRoute route) {
        List<RouteLocation> stops = allStops(route);
        try {
            RoadRouteService.RoadRoute road = roadRouteService.computeRoute(stops);
            if (road != null && road.encodedPolyline() != null && !road.encodedPolyline().isBlank()) {
                log.info("Road path for demo route {} from {}", route.routeNumber(), road.source());
                return road.encodedPolyline();
            }
        } catch (Exception e) {
            log.warn("Road routing failed for demo route {}: {}", route.routeNumber(), e.getMessage());
        }
        log.warn("No road path for demo route {}, using straight lines between its stops", route.routeNumber());
        return PolylineDecoder.encode(interpolate(stops, 20));
    }

    private static List<LatLng> interpolate(List<RouteLocation> stops, int stepsPerSegment) {
        List<LatLng> result = new ArrayList<>();
        for (int i = 0; i < stops.size() - 1; i++) {
            RouteLocation a = stops.get(i);
            RouteLocation b = stops.get(i + 1);
            for (int s = 0; s < stepsPerSegment; s++) {
                double f = (double) s / stepsPerSegment;
                result.add(new LatLng(a.getLatitude() + (b.getLatitude() - a.getLatitude()) * f,
                        a.getLongitude() + (b.getLongitude() - a.getLongitude()) * f));
            }
        }
        RouteLocation last = stops.get(stops.size() - 1);
        result.add(new LatLng(last.getLatitude(), last.getLongitude()));
        return result;
    }
}
