package com.bustracker.backend.service.mock;

import com.bustracker.backend.client.GoogleRoutesClient;
import com.bustracker.backend.client.OsrmRoutesClient;
import com.bustracker.backend.util.PolylineDecoder;

import com.bustracker.backend.entity.Bus;
import com.bustracker.backend.entity.Owner;
import com.bustracker.backend.entity.RouteLocation;
import com.bustracker.backend.entity.RouteWaypoint;
import com.bustracker.backend.repository.BusRepository;
import com.bustracker.backend.repository.OwnerRepository;
import com.bustracker.backend.client.GoogleRoutesClient.LatLngPoint;
import com.bustracker.backend.util.PolylineDecoder.LatLng;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.CommandLineRunner;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.List;

@Component
public class MockBusSeeder implements CommandLineRunner {

    private static final Logger log = LoggerFactory.getLogger(MockBusSeeder.class);

    private final BusRepository busRepository;
    private final OwnerRepository ownerRepository;
    private final GoogleRoutesClient googleRoutesClient;
    private final OsrmRoutesClient osrmRoutesClient;
    private final com.bustracker.backend.service.transit.TransitGraphService transitGraphService;

    @Value("${app.mock-buses.enabled:true}")
    private boolean mockBusesEnabled;

    public MockBusSeeder(BusRepository busRepository,
                          OwnerRepository ownerRepository,
                          GoogleRoutesClient googleRoutesClient,
                          OsrmRoutesClient osrmRoutesClient,
                          com.bustracker.backend.service.transit.TransitGraphService transitGraphService) {
        this.busRepository = busRepository;
        this.ownerRepository = ownerRepository;
        this.googleRoutesClient = googleRoutesClient;
        this.osrmRoutesClient = osrmRoutesClient;
        this.transitGraphService = transitGraphService;
    }

    @Override
    @Transactional
    public void run(String... args) {
        seedAll(false);
    }

    /** Studio "reseed": same as startup, but asks the routing APIs again for every route. */
    @Transactional
    public void reseed() {
        seedAll(true);
    }

    private void seedAll(boolean refreshPolylines) {
        if (!mockBusesEnabled) {
            log.info("Mock bus seeding is disabled by app.mock-buses.enabled=false");
            return;
        }

        // Several buses per route so the journey planner has to pick the earliest one the passenger can catch.
        // Buses on a route share one road polyline (one routing call per route, reused across restarts).
        seedRoute("138", MockBusSeeder::route138, refreshPolylines, List.of(
                new MockBusSpec("MOCK-BUS-138", "mock-owner-138", "NC-1380", "AC Luxury", "FORWARD", true, null),
                new MockBusSpec("MOCK-BUS-138-B", "mock-owner-138-b", "NB-4521", "Standard", "FORWARD", true, null),
                new MockBusSpec("MOCK-BUS-138-C", "mock-owner-138-c", "ND-7734", "Semi-Comfort", "REVERSE", true, null),
                // Not live yet: leaves its first stop 20 minutes after the backend starts (or reseeds)
                new MockBusSpec("MOCK-BUS-138-D", "mock-owner-138-d", "NC-2290", "AC Luxury", "FORWARD", false, 20)
        ));

        seedRoute("176", MockBusSeeder::route176, refreshPolylines, List.of(
                new MockBusSpec("MOCK-BUS-176", "mock-owner-176", "ND-1760", "Semi-Comfort", "FORWARD", true, null),
                new MockBusSpec("MOCK-BUS-176-B", "mock-owner-176-b", "NA-3317", "Standard", "FORWARD", true, null)
        ));

        seedRoute("154", MockBusSeeder::route154, refreshPolylines, List.of(
                new MockBusSpec("MOCK-BUS-154", "mock-owner-154", "WP-1540", "Standard", "FORWARD", true, null)
        ));

        // Galle Road corridor: crosses 154 at Bambalapitiya / Wellawatte and meets 138 at Pettah
        seedRoute("100", MockBusSeeder::route100, refreshPolylines, List.of(
                new MockBusSpec("MOCK-BUS-100-A", "mock-owner-100-a", "NB-1001", "Standard", "FORWARD", true, null),
                new MockBusSpec("MOCK-BUS-100-B", "mock-owner-100-b", "NC-1002", "AC Luxury", "FORWARD", true, null),
                new MockBusSpec("MOCK-BUS-100-C", "mock-owner-100-c", "ND-1003", "Semi-Comfort", "REVERSE", true, null)
        ));

        // Index all seeded mock buses into the transit graph
        busRepository.findAll().forEach(transitGraphService::addOrUpdateBusRoute);
    }

    // ---------------------------------------------------------------------------------------------
    // Seed data
    // ---------------------------------------------------------------------------------------------

    /** One bus on a route. departInMinutes != null means not live, with a departure that many minutes from now. */
    private record MockBusSpec(String id, String ownerId, String plate, String busType,
                               String initialDirection, boolean active, Integer departInMinutes) {}

    /** A route's stops. Built fresh for every bus because they are embedded values of each Bus row. */
    private record RouteStops(RouteLocation origin, List<RouteWaypoint> waypoints, RouteLocation destination) {}

    private static RouteLocation loc(String id, String place, String city, double lat, double lng) {
        return new RouteLocation(id, place, city, lat, lng);
    }

    private static RouteStops route138() {
        List<RouteWaypoint> w = new ArrayList<>();
        w.add(new RouteWaypoint(loc("wp-138-1", "Delkanda Junction", "Delkanda", 6.8629229, 79.8989088), 1));
        w.add(new RouteWaypoint(loc("wp-138-2", "Nugegoda Supermarket", "Nugegoda", 6.872879, 79.8890875), 2));
        w.add(new RouteWaypoint(loc("wp-138-3", "Kirulapone Market", "Kirulapone", 6.8783415, 79.8646364), 3));
        w.add(new RouteWaypoint(loc("wp-138-4", "Havelock Town", "Havelock Town", 6.8825525, 79.8575802), 4));
        w.add(new RouteWaypoint(loc("wp-138-5", "Thummulla Junction", "Thummulla", 6.8970394, 79.8572486), 5));
        w.add(new RouteWaypoint(loc("wp-138-6", "Town Hall", "Colombo 07", 6.9158555, 79.8589205), 6));
        w.add(new RouteWaypoint(loc("wp-138-7", "Maradana Technical", "Maradana", 6.932196, 79.8568729), 7));
        return new RouteStops(
                loc("mock-p-138-0", "Maharagama Central Stand", "Maharagama", 6.8484554, 79.9229402),
                w,
                loc("mock-p-138-dest", "Pettah Central Bus Stand", "Pettah", 6.9339798, 79.8476448));
    }

    private static RouteStops route176() {
        List<RouteWaypoint> w = new ArrayList<>();
        w.add(new RouteWaypoint(loc("wp-176-1", "Kohuwala Junction", "Kohuwala", 6.8585, 79.8845), 1));
        w.add(new RouteWaypoint(loc("wp-176-2", "Nugegoda Supermarket", "Nugegoda", 6.8724, 79.8886), 2));
        w.add(new RouteWaypoint(loc("wp-176-3", "Nawala Junction", "Nawala", 6.8880, 79.8870), 3));
        w.add(new RouteWaypoint(loc("wp-176-4", "Rajagiriya Flyover", "Rajagiriya", 6.9080, 79.8920), 4));
        w.add(new RouteWaypoint(loc("wp-176-5", "Borella Junction", "Borella", 6.9145, 79.8775), 5));
        w.add(new RouteWaypoint(loc("wp-176-6", "Dematagoda Station", "Dematagoda", 6.9310, 79.8760), 6));
        return new RouteStops(
                loc("mock-p-176-0", "Karagampitiya Bus Terminal", "Dehiwala", 6.8520, 79.8710),
                w,
                loc("mock-p-176-dest", "Hettiyawatte Junction", "Colombo", 6.9450, 79.8620));
    }

    private static RouteStops route154() {
        List<RouteWaypoint> w = new ArrayList<>();
        w.add(new RouteWaypoint(loc("wp-154-1", "Ratmalana Junction", "Ratmalana", 6.8280, 79.8720), 1));
        w.add(new RouteWaypoint(loc("wp-154-2", "Mount Lavinia Junction", "Mount Lavinia", 6.8380, 79.8660), 2));
        w.add(new RouteWaypoint(loc("wp-154-3", "Wellawatte Roxy", "Wellawatte", 6.8730, 79.8600), 3));
        w.add(new RouteWaypoint(loc("wp-154-4", "Bambalapitiya Junction", "Bambalapitiya", 6.8920, 79.8560), 4));
        w.add(new RouteWaypoint(loc("wp-154-5", "Borella Junction", "Borella", 6.9145, 79.8775), 5));
        w.add(new RouteWaypoint(loc("wp-154-6", "Peliyagoda New Bridge", "Peliyagoda", 6.9530, 79.8800), 6));
        return new RouteStops(
                loc("mock-p-154-0", "Angulana Station", "Moratuwa", 6.8150, 79.8820),
                w,
                loc("mock-p-154-dest", "Kiribathgoda Bus Stand", "Kiribathgoda", 6.9800, 79.9280));
    }

    private static RouteStops route100() {
        List<RouteWaypoint> w = new ArrayList<>();
        w.add(new RouteWaypoint(loc("wp-100-1", "Galle Face", "Colombo 03", 6.9245, 79.8455), 1));
        w.add(new RouteWaypoint(loc("wp-100-2", "Kollupitiya Junction", "Kollupitiya", 6.9110, 79.8500), 2));
        w.add(new RouteWaypoint(loc("wp-100-3", "Bambalapitiya Junction", "Bambalapitiya", 6.8920, 79.8560), 3));
        w.add(new RouteWaypoint(loc("wp-100-4", "Wellawatte Roxy", "Wellawatte", 6.8755, 79.8595), 4));
        w.add(new RouteWaypoint(loc("wp-100-5", "Dehiwala Junction", "Dehiwala", 6.8510, 79.8655), 5));
        w.add(new RouteWaypoint(loc("wp-100-6", "Mount Lavinia Junction", "Mount Lavinia", 6.8380, 79.8660), 6));
        w.add(new RouteWaypoint(loc("wp-100-7", "Moratuwa Bus Stand", "Moratuwa", 6.7735, 79.8825), 7));
        return new RouteStops(
                loc("mock-p-100-0", "Pettah Central Bus Stand", "Pettah", 6.9339798, 79.8476448),
                w,
                loc("mock-p-100-dest", "Panadura Bus Stand", "Panadura", 6.7133, 79.9026));
    }

    // ---------------------------------------------------------------------------------------------
    // Seeding
    // ---------------------------------------------------------------------------------------------

    private void seedRoute(String routeNumber, java.util.function.Supplier<RouteStops> stops,
                           boolean refreshPolyline, List<MockBusSpec> specs) {
        String polyline = refreshPolyline ? null : findReusablePolyline(specs, stops.get());
        if (polyline == null) {
            RouteStops r = stops.get();
            polyline = fetchOrFallbackPolyline(r.origin(), r.waypoints(), r.destination());
        }

        for (MockBusSpec spec : specs) {
            RouteStops r = stops.get();
            Owner owner = ownerRepository.findById(spec.ownerId())
                    .orElseGet(() -> ownerRepository.save(new Owner(spec.ownerId(), spec.ownerId() + "@mock.bus")));

            Bus bus = busRepository.findById(spec.id()).orElseGet(() -> {
                Bus newBus = new Bus();
                newBus.setId(spec.id());
                return newBus;
            });

            bus.setPlateNumber(spec.plate());
            bus.setRouteNumber(routeNumber);
            bus.setBusType(spec.busType());
            bus.setOriginLocation(r.origin());
            bus.setDestinationLocation(r.destination());
            bus.setWaypoints(r.waypoints());
            bus.setActive(spec.active());
            if (bus.getTravelDirection() == null || bus.getTravelDirection().isBlank()) {
                bus.setTravelDirection(spec.initialDirection());
            }
            if (spec.departInMinutes() != null) {
                bus.setNextDepartureTime(LocalTime.now().plusMinutes(spec.departInMinutes())
                        .format(DateTimeFormatter.ofPattern("HH:mm")));
                bus.setNextTripDirection(spec.initialDirection());
            }
            if (!polyline.equals(bus.getRoutePolyline())) {
                bus.setRoutePolyline(polyline);
                bus.setH3Cells(null); // stale for the new road path; the graph derives them again
            }
            bus.setOwner(owner);

            busRepository.save(bus);
        }
        log.info("Seeded route {} with {} mock buses", routeNumber, specs.size());
    }

    /** A stored polyline from any bus of this route whose stops are unchanged, so restarts cost no routing calls. */
    private String findReusablePolyline(List<MockBusSpec> specs, RouteStops wanted) {
        for (MockBusSpec spec : specs) {
            Bus existing = busRepository.findById(spec.id()).orElse(null);
            if (existing == null) continue;
            String poly = existing.getRoutePolyline();
            if (poly == null || poly.isBlank()) continue;
            if (sameStops(existing, wanted)) return poly;
        }
        return null;
    }

    private static boolean sameStops(Bus bus, RouteStops wanted) {
        if (!samePoint(bus.getOriginLocation(), wanted.origin())) return false;
        if (!samePoint(bus.getDestinationLocation(), wanted.destination())) return false;
        List<RouteWaypoint> have = bus.getWaypoints() == null ? List.of() : new ArrayList<>(bus.getWaypoints());
        have.sort(java.util.Comparator.comparingInt(RouteWaypoint::getOrderIndex));
        List<RouteWaypoint> want = wanted.waypoints();
        if (have.size() != want.size()) return false;
        for (int i = 0; i < have.size(); i++) {
            if (!samePoint(have.get(i).getLocation(), want.get(i).getLocation())) return false;
        }
        return true;
    }

    private static boolean samePoint(RouteLocation a, RouteLocation b) {
        if (a == null || b == null) return false;
        return Math.abs(a.getLatitude() - b.getLatitude()) < 1e-6 && Math.abs(a.getLongitude() - b.getLongitude()) < 1e-6;
    }

    public String fetchOrFallbackPolyline(
            RouteLocation origin,
            List<RouteWaypoint> waypoints,
            RouteLocation destination
    ) {
        // Prepare coordinates
        OsrmRoutesClient.LatLngPoint osrmOrigin = new OsrmRoutesClient.LatLngPoint(origin.getLatitude(), origin.getLongitude());
        OsrmRoutesClient.LatLngPoint osrmDest = new OsrmRoutesClient.LatLngPoint(destination.getLatitude(), destination.getLongitude());
        List<OsrmRoutesClient.LatLngPoint> osrmIntermediates = new ArrayList<>();

        LatLngPoint googleOrigin = new LatLngPoint(origin.getLatitude(), origin.getLongitude());
        LatLngPoint googleDest = new LatLngPoint(destination.getLatitude(), destination.getLongitude());
        List<LatLngPoint> googleIntermediates = new ArrayList<>();

        if (waypoints != null) {
            for (RouteWaypoint wp : waypoints) {
                if (wp.getLocation() != null) {
                    double lat = wp.getLocation().getLatitude();
                    double lng = wp.getLocation().getLongitude();
                    osrmIntermediates.add(new OsrmRoutesClient.LatLngPoint(lat, lng));
                    googleIntermediates.add(new LatLngPoint(lat, lng));
                }
            }
        }

        // 1. Primary method: Google Routes API (exact same routing engine and polyline encoding as frontend)
        try {
            String googleEncoded = googleRoutesClient.computeEncodedRoadPolyline(googleOrigin, googleIntermediates, googleDest);
            if (googleEncoded != null && !googleEncoded.trim().isEmpty()) {
                log.info("Successfully fetched road-following polyline via Google Routes API.");
                return googleEncoded;
            }
        } catch (Exception e) {
            log.warn("Google Routes API encountered an error: {}", e.getMessage());
        }

        // 2. Secondary fallback: OSRM API
        try {
            String osrmEncoded = osrmRoutesClient.computeEncodedRoadPolyline(osrmOrigin, osrmIntermediates, osrmDest);
            if (osrmEncoded != null && !osrmEncoded.trim().isEmpty()) {
                log.info("Successfully fetched road-following polyline via OSRM fallback.");
                return osrmEncoded;
            }
        } catch (Exception e) {
            log.warn("OSRM routing encountered an error: {}", e.getMessage());
        }

        // 3. Last resort fallback: Interpolation
        log.warn("All road routing APIs failed or unavailable. Falling back to smooth interpolation.");
        List<LatLng> fallbackPath = generateInterpolatedPath(origin, waypoints, destination, 20);
        return PolylineDecoder.encode(fallbackPath);
    }

    private List<LatLng> generateInterpolatedPath(
            RouteLocation origin,
            List<RouteWaypoint> waypoints,
            RouteLocation destination,
            int stepsPerSegment
    ) {
        List<LatLng> keyPoints = new ArrayList<>();
        keyPoints.add(new LatLng(origin.getLatitude(), origin.getLongitude()));
        if (waypoints != null) {
            for (RouteWaypoint wp : waypoints) {
                if (wp.getLocation() != null) {
                    keyPoints.add(new LatLng(wp.getLocation().getLatitude(), wp.getLocation().getLongitude()));
                }
            }
        }
        keyPoints.add(new LatLng(destination.getLatitude(), destination.getLongitude()));

        List<LatLng> result = new ArrayList<>();
        for (int i = 0; i < keyPoints.size() - 1; i++) {
            LatLng p1 = keyPoints.get(i);
            LatLng p2 = keyPoints.get(i + 1);

            for (int s = 0; s < stepsPerSegment; s++) {
                double fraction = (double) s / stepsPerSegment;
                double lat = p1.latitude() + (p2.latitude() - p1.latitude()) * fraction;
                double lng = p1.longitude() + (p2.longitude() - p1.longitude()) * fraction;
                result.add(new LatLng(lat, lng));
            }
        }
        result.add(keyPoints.get(keyPoints.size() - 1));
        return result;
    }
}
