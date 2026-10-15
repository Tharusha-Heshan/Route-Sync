package com.bustracker.backend.service.mock;

import com.bustracker.backend.model.Bus;
import com.bustracker.backend.model.Owner;
import com.bustracker.backend.model.RouteLocation;
import com.bustracker.backend.model.RouteWaypoint;
import com.bustracker.backend.repository.BusRepository;
import com.bustracker.backend.repository.OwnerRepository;
import com.bustracker.backend.service.mock.GoogleRoutesClient.LatLngPoint;
import com.bustracker.backend.service.mock.PolylineDecoder.LatLng;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.CommandLineRunner;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.util.ArrayList;
import java.util.List;

@Component
public class MockBusSeeder implements CommandLineRunner {

    private static final Logger log = LoggerFactory.getLogger(MockBusSeeder.class);

    private final BusRepository busRepository;
    private final OwnerRepository ownerRepository;
    private final GoogleRoutesClient googleRoutesClient;
    private final OsrmRoutesClient osrmRoutesClient;
    private final com.bustracker.backend.service.graph.TransitGraphService transitGraphService;

    @Value("${app.mock-buses.enabled:true}")
    private boolean mockBusesEnabled;

    public MockBusSeeder(BusRepository busRepository,
                          OwnerRepository ownerRepository,
                          GoogleRoutesClient googleRoutesClient,
                          OsrmRoutesClient osrmRoutesClient,
                          com.bustracker.backend.service.graph.TransitGraphService transitGraphService) {
        this.busRepository = busRepository;
        this.ownerRepository = ownerRepository;
        this.googleRoutesClient = googleRoutesClient;
        this.osrmRoutesClient = osrmRoutesClient;
        this.transitGraphService = transitGraphService;
    }

    @Override
    @Transactional
    public void run(String... args) {
        if (!mockBusesEnabled) {
            log.info("Mock bus seeding is disabled by app.mock-buses.enabled=false");
            return;
        }

        seedOrUpdateBus138();
        seedOrUpdateBus176();
        seedOrUpdateBus154();

        // Index all seeded mock buses into the transit graph
        busRepository.findAll().forEach(transitGraphService::addOrUpdateBusRoute);
    }

    private void seedOrUpdateBus138() {
        String busId = "MOCK-BUS-138";

        Owner owner = ownerRepository.findById("mock-owner-138")
                .orElseGet(() -> ownerRepository.save(new Owner("mock-owner-138", "owner138@mock.bus")));

        RouteLocation origin = new RouteLocation("mock-p-138-0", "Maharagama Central Stand", "Maharagama", 6.8484554, 79.9229402);
        RouteLocation destination = new RouteLocation("mock-p-138-dest", "Pettah Central Bus Stand", "Pettah", 6.9339798, 79.8476448);

        List<RouteWaypoint> waypoints = new ArrayList<>();
        waypoints.add(new RouteWaypoint(new RouteLocation("wp-138-1", "Delkanda Junction", "Delkanda", 6.8629229, 79.8989088), 1));
        waypoints.add(new RouteWaypoint(new RouteLocation("wp-138-2", "Nugegoda Supermarket", "Nugegoda", 6.872879, 79.8890875), 2));
        waypoints.add(new RouteWaypoint(new RouteLocation("wp-138-3", "Kirulapone Market", "Kirulapone", 6.8783415, 79.8646364), 3));
        waypoints.add(new RouteWaypoint(new RouteLocation("wp-138-4", "Havelock Town", "Havelock Town", 6.8825525, 79.8575802), 4));
        waypoints.add(new RouteWaypoint(new RouteLocation("wp-138-5", "Thummulla Junction", "Thummulla", 6.8970394, 79.8572486), 5));
        waypoints.add(new RouteWaypoint(new RouteLocation("wp-138-6", "Town Hall", "Colombo 07", 6.9158555, 79.8589205), 6));
        waypoints.add(new RouteWaypoint(new RouteLocation("wp-138-7", "Maradana Technical", "Maradana", 6.932196, 79.8568729), 7));

        String roadPolyline = fetchOrFallbackPolyline(origin, waypoints, destination);

        Bus bus = busRepository.findById(busId).orElseGet(() -> {
            Bus newBus = new Bus();
            newBus.setId(busId);
            return newBus;
        });

        bus.setPlateNumber("NC-1380");
        bus.setRouteNumber("138");
        bus.setBusType("AC Luxury");
        bus.setOriginLocation(origin);
        bus.setDestinationLocation(destination);
        bus.setWaypoints(waypoints);
        bus.setActive(true);
        if (bus.getTravelDirection() == null) {
            bus.setTravelDirection("FORWARD");
        }
        bus.setRoutePolyline(roadPolyline);
        bus.setOwner(owner);

        busRepository.save(bus);
        log.info("Successfully seeded/updated Bus 138 (Plate: NC-1380) with true road polyline!");
    }

    private void seedOrUpdateBus176() {
        String busId = "MOCK-BUS-176";

        Owner owner = ownerRepository.findById("mock-owner-176")
                .orElseGet(() -> ownerRepository.save(new Owner("mock-owner-176", "owner176@mock.bus")));

        RouteLocation origin = new RouteLocation("mock-p-176-0", "Karagampitiya Bus Terminal", "Dehiwala", 6.8520, 79.8710);
        RouteLocation destination = new RouteLocation("mock-p-176-dest", "Hettiyawatte Junction", "Colombo", 6.9450, 79.8620);

        List<RouteWaypoint> waypoints = new ArrayList<>();
        waypoints.add(new RouteWaypoint(new RouteLocation("wp-176-1", "Kohuwala Junction", "Kohuwala", 6.8585, 79.8845), 1));
        waypoints.add(new RouteWaypoint(new RouteLocation("wp-176-2", "Nugegoda Supermarket", "Nugegoda", 6.8724, 79.8886), 2));
        waypoints.add(new RouteWaypoint(new RouteLocation("wp-176-3", "Nawala Junction", "Nawala", 6.8880, 79.8870), 3));
        waypoints.add(new RouteWaypoint(new RouteLocation("wp-176-4", "Rajagiriya Flyover", "Rajagiriya", 6.9080, 79.8920), 4));
        waypoints.add(new RouteWaypoint(new RouteLocation("wp-176-5", "Borella Junction", "Borella", 6.9145, 79.8775), 5));
        waypoints.add(new RouteWaypoint(new RouteLocation("wp-176-6", "Dematagoda Station", "Dematagoda", 6.9310, 79.8760), 6));

        String roadPolyline = fetchOrFallbackPolyline(origin, waypoints, destination);

        Bus bus = busRepository.findById(busId).orElseGet(() -> {
            Bus newBus = new Bus();
            newBus.setId(busId);
            return newBus;
        });

        bus.setPlateNumber("ND-1760");
        bus.setRouteNumber("176");
        bus.setBusType("Semi-Comfort");
        bus.setOriginLocation(origin);
        bus.setDestinationLocation(destination);
        bus.setWaypoints(waypoints);
        bus.setActive(true);
        if (bus.getTravelDirection() == null) {
            bus.setTravelDirection("FORWARD");
        }
        bus.setRoutePolyline(roadPolyline);
        bus.setOwner(owner);

        busRepository.save(bus);
        log.info("Successfully seeded/updated Bus 176 (Plate: ND-1760) with true road polyline!");
    }

    private void seedOrUpdateBus154() {
        String busId = "MOCK-BUS-154";

        Owner owner = ownerRepository.findById("mock-owner-154")
                .orElseGet(() -> ownerRepository.save(new Owner("mock-owner-154", "owner154@mock.bus")));

        RouteLocation origin = new RouteLocation("mock-p-154-0", "Angulana Station", "Moratuwa", 6.8150, 79.8820);
        RouteLocation destination = new RouteLocation("mock-p-154-dest", "Kiribathgoda Bus Stand", "Kiribathgoda", 6.9800, 79.9280);

        List<RouteWaypoint> waypoints = new ArrayList<>();
        waypoints.add(new RouteWaypoint(new RouteLocation("wp-154-1", "Ratmalana Junction", "Ratmalana", 6.8280, 79.8720), 1));
        waypoints.add(new RouteWaypoint(new RouteLocation("wp-154-2", "Mount Lavinia Junction", "Mount Lavinia", 6.8380, 79.8660), 2));
        waypoints.add(new RouteWaypoint(new RouteLocation("wp-154-3", "Wellawatte Roxy", "Wellawatte", 6.8730, 79.8600), 3));
        waypoints.add(new RouteWaypoint(new RouteLocation("wp-154-4", "Bambalapitiya Junction", "Bambalapitiya", 6.8920, 79.8560), 4));
        waypoints.add(new RouteWaypoint(new RouteLocation("wp-154-5", "Borella Junction", "Borella", 6.9145, 79.8775), 5));
        waypoints.add(new RouteWaypoint(new RouteLocation("wp-154-6", "Peliyagoda New Bridge", "Peliyagoda", 6.9530, 79.8800), 6));

        String roadPolyline = fetchOrFallbackPolyline(origin, waypoints, destination);

        Bus bus = busRepository.findById(busId).orElseGet(() -> {
            Bus newBus = new Bus();
            newBus.setId(busId);
            return newBus;
        });

        bus.setPlateNumber("WP-1540");
        bus.setRouteNumber("154");
        bus.setBusType("Standard");
        bus.setOriginLocation(origin);
        bus.setDestinationLocation(destination);
        bus.setWaypoints(waypoints);
        bus.setActive(true);
        if (bus.getTravelDirection() == null) {
            bus.setTravelDirection("FORWARD");
        }
        bus.setRoutePolyline(roadPolyline);
        bus.setOwner(owner);

        busRepository.save(bus);
        log.info("Successfully seeded/updated Bus 154 (Plate: WP-1540) with true road polyline!");
    }

    private String fetchOrFallbackPolyline(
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
