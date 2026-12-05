package com.bustracker.backend.service.mock;

import com.bustracker.backend.cluster.ClusterLock;
import com.bustracker.backend.entity.Bus;
import com.bustracker.backend.repository.BusRepository;
import com.bustracker.backend.service.bus.BusSimulationService;
import com.bustracker.backend.service.transit.RouteGeometry;
import com.bustracker.backend.service.transit.TransitGraphService;
import com.bustracker.backend.util.PolylineDecoder;
import com.bustracker.backend.util.PolylineDecoder.LatLng;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import jakarta.annotation.PreDestroy;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import java.time.Duration;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ThreadLocalRandom;

/**
 * Drives the demo buses ({@link Bus#isMock()}) along their road paths at realistic speeds, so live
 * positions, speeds and ETAs behave like a real bus. At each end of the route a bus waits a few minutes,
 * then turns around: its direction is saved, the live copy and the transit graph follow.
 *
 * With several backend instances only one drives the buses: the one holding the Redis lock
 * {@value #LEADER_KEY}, renewed every tick. If it stops, another instance takes over within
 * LEADER_TTL and carries on from the buses' last live positions.
 */
@Service
public class MockBusSimulationWorker {

    private static final Logger log = LoggerFactory.getLogger(MockBusSimulationWorker.class);

    private static final long TICK_MS = 2500;
    private static final long TERMINUS_DWELL_MS = 5 * 60_000L;
    private static final double CITY_MIN_KMH = 35, CITY_MAX_KMH = 55;
    private static final double EXPRESS_MIN_KMH = 65, EXPRESS_MAX_KMH = 85;
    private static final double HEADING_LOOKAHEAD_M = 25;
    private static final double RESUME_MAX_OFF_PATH_M = 300;
    static final String LEADER_KEY = "mock-sim:leader";
    private static final Duration LEADER_TTL = Duration.ofSeconds(10);

    private final BusRepository busRepository;
    private final BusSimulationService simulationService;
    private final TransitGraphService transitGraphService;
    private final ClusterLock clusterLock;

    @Value("${app.mock-buses.simulation-enabled:true}")
    private boolean simulationEnabled;

    private static class BusState {
        final String busId;
        final String ownerUid;
        final List<LatLng> path;      // stored (FORWARD) order
        final double[] cumulative;    // metres from the path start at each vertex
        final boolean express;
        double distance;              // metres from the path start
        boolean forward;
        double speedKmh;
        double targetKmh;
        long dwellUntilMs;            // > 0 while waiting at a terminus

        BusState(String busId, String ownerUid, List<LatLng> path, double[] cumulative, boolean express) {
            this.busId = busId;
            this.ownerUid = ownerUid;
            this.path = path;
            this.cumulative = cumulative;
            this.express = express;
        }

        double length() {
            return cumulative[cumulative.length - 1];
        }
    }

    private final Map<String, BusState> states = new ConcurrentHashMap<>();
    private volatile boolean started = false;   // application ready: ticks may run
    private volatile boolean leading = false;   // this instance holds the lock and drives the buses

    public MockBusSimulationWorker(BusRepository busRepository,
                                   BusSimulationService simulationService,
                                   TransitGraphService transitGraphService,
                                   ClusterLock clusterLock) {
        this.busRepository = busRepository;
        this.simulationService = simulationService;
        this.transitGraphService = transitGraphService;
        this.clusterLock = clusterLock;
    }

    /** Runs after every CommandLineRunner, so the seeder has finished. */
    @EventListener(ApplicationReadyEvent.class)
    public void start() {
        if (!simulationEnabled) {
            log.info("Demo bus simulation is disabled by app.mock-buses.simulation-enabled=false");
            return;
        }
        started = true;
    }

    @PreDestroy
    public void stop() {
        if (leading) clusterLock.release(LEADER_KEY);
    }

    /** Loads the demo buses when this instance becomes the one driving them. */
    private synchronized void loadBuses() {
        states.clear();

        // Buses sharing a route start evenly spaced along it (at 1/2n, 3/2n, ...).
        Map<String, List<Bus>> byRoute = new TreeMap<>();
        for (Bus bus : busRepository.findAll()) {
            if (bus.isMock() && bus.isActive()) {
                byRoute.computeIfAbsent(bus.getRouteNumber() + "|" + bus.getRoutePolyline(), k -> new ArrayList<>()).add(bus);
            }
        }
        for (List<Bus> group : byRoute.values()) {
            group.sort(Comparator.comparing(Bus::getId));
            for (int k = 0; k < group.size(); k++) {
                double fraction = group.size() > 1
                        ? (k + 0.5) / group.size()
                        : 0.15 + (Math.abs(group.get(k).getId().hashCode()) % 70) / 100.0;
                register(group.get(k), fraction);
            }
        }
        log.info("Demo bus simulation running on this instance with {} buses", states.size());
    }

    private void register(Bus bus, double startFraction) {
        List<LatLng> path = PolylineDecoder.decode(bus.getRoutePolyline());
        if (path.size() < 2) return;

        double[] cumulative = new double[path.size()];
        for (int i = 1; i < path.size(); i++) {
            LatLng a = path.get(i - 1), b = path.get(i);
            cumulative[i] = cumulative[i - 1] + RouteGeometry.haversineMeters(a.latitude(), a.longitude(), b.latitude(), b.longitude());
        }
        if (cumulative[cumulative.length - 1] <= 0) return;

        String ownerUid = bus.getOwner() != null ? bus.getOwner().getFirebaseUid() : "mock-system";
        boolean express = bus.getRouteNumber() != null && bus.getRouteNumber().toUpperCase().startsWith("EX");
        BusState s = new BusState(bus.getId(), ownerUid, path, cumulative, express);
        s.forward = !"REVERSE".equalsIgnoreCase(bus.getTravelDirection());
        BusSimulationService.LiveLocation live = simulationService.getLiveLocation(bus.getId());
        if (live != null && neverMoved(bus, live)) live = null;
        Double resumeAt = live != null ? distanceAlongPath(s, live.latitude(), live.longitude()) : null;
        s.distance = resumeAt != null ? resumeAt : startFraction * s.length();
        s.targetKmh = randomSpeed(s);
        s.speedKmh = s.targetKmh;
        states.put(bus.getId(), s);

        simulationService.registerLiveBus(bus, ownerUid, liveLocation(s));
    }

    /** Still parked at its origin stop, where live tracking puts a bus before anything has driven it. */
    private static boolean neverMoved(Bus bus, BusSimulationService.LiveLocation live) {
        return live.speed() == 0 && bus.getOriginLocation() != null
                && live.latitude() == bus.getOriginLocation().getLatitude()
                && live.longitude() == bus.getOriginLocation().getLongitude();
    }

    /** Distance from the path start of the vertex nearest to a point, or null when the point is far off the path. */
    private static Double distanceAlongPath(BusState s, double lat, double lng) {
        double best = Double.MAX_VALUE;
        int bestIndex = -1;
        for (int i = 0; i < s.path.size(); i++) {
            LatLng p = s.path.get(i);
            double d = RouteGeometry.haversineMeters(lat, lng, p.latitude(), p.longitude());
            if (d < best) {
                best = d;
                bestIndex = i;
            }
        }
        return bestIndex >= 0 && best <= RESUME_MAX_OFF_PATH_M ? s.cumulative[bestIndex] : null;
    }

    @Scheduled(fixedRate = TICK_MS, initialDelay = TICK_MS)
    public void tick() {
        if (!started) return;

        boolean leader;
        try {
            leader = clusterLock.acquireOrRenew(LEADER_KEY, LEADER_TTL);
        } catch (Exception e) {
            log.warn("Demo bus simulation paused, Redis unavailable: {}", e.getMessage());
            return;
        }
        if (!leader) {
            if (leading) {
                leading = false;
                states.clear();
                log.info("Another instance now drives the demo buses");
            }
            return;
        }
        if (!leading) {
            leading = true;
            loadBuses();
        }

        long now = System.currentTimeMillis();

        for (BusState s : states.values()) {
            try {
                step(s, now);
            } catch (Exception e) {
                log.warn("Demo bus {} tick failed: {}", s.busId, e.getMessage());
            }
        }
    }

    private void step(BusState s, long now) {
        if (s.dwellUntilMs > 0) {
            if (now < s.dwellUntilMs) {
                s.speedKmh = 0;
                publish(s);
                return;
            }
            s.dwellUntilMs = 0;
            turnAround(s);
        }

        // Ease towards a target speed that changes now and then, like traffic.
        if (ThreadLocalRandom.current().nextDouble() < 0.04) s.targetKmh = randomSpeed(s);
        s.speedKmh += (s.targetKmh - s.speedKmh) * 0.2;

        double metres = s.speedKmh / 3.6 * (TICK_MS / 1000.0);
        s.distance += s.forward ? metres : -metres;

        if (s.distance >= s.length() || s.distance <= 0) {
            s.distance = Math.max(0, Math.min(s.length(), s.distance));
            s.speedKmh = 0;
            s.dwellUntilMs = now + TERMINUS_DWELL_MS;
        }
        publish(s);
    }

    /** Sends the bus's current position, speed and heading to live tracking. */
    private void publish(BusState s) {
        BusSimulationService.LiveLocation loc = liveLocation(s);
        simulationService.updateLiveBusLocation(s.busId, loc.latitude(), loc.longitude(), loc.speed(), loc.heading());
    }

    private BusSimulationService.LiveLocation liveLocation(BusState s) {
        LatLng here = pointAt(s, s.distance);
        double ahead = s.forward ? s.distance + HEADING_LOOKAHEAD_M : s.distance - HEADING_LOOKAHEAD_M;
        LatLng next = pointAt(s, Math.max(0, Math.min(s.length(), ahead)));
        double heading = (next.latitude() == here.latitude() && next.longitude() == here.longitude())
                ? 0 : PolylineDecoder.computeHeading(here, next);
        return new BusSimulationService.LiveLocation(here.latitude(), here.longitude(), Math.round(s.speedKmh), heading);
    }

    private static LatLng pointAt(BusState s, double distance) {
        double[] cum = s.cumulative;
        int lo = 0, hi = cum.length - 1;
        while (hi - lo > 1) {
            int mid = (lo + hi) >>> 1;
            if (cum[mid] <= distance) lo = mid; else hi = mid;
        }
        double span = cum[hi] - cum[lo];
        double f = span > 0 ? (distance - cum[lo]) / span : 0;
        LatLng a = s.path.get(lo), b = s.path.get(hi);
        return new LatLng(a.latitude() + (b.latitude() - a.latitude()) * f,
                a.longitude() + (b.longitude() - a.longitude()) * f);
    }

    /** Flips direction at a terminus: saved on the bus, then the live copy and the transit graph follow. */
    private void turnAround(BusState s) {
        s.forward = !s.forward;
        String direction = s.forward ? "FORWARD" : "REVERSE";
        Bus bus = busRepository.findById(s.busId).orElse(null);
        if (bus == null) {
            states.remove(s.busId);
            simulationService.removeBus(s.busId);
            return;
        }
        bus.setTravelDirection(direction);
        busRepository.save(bus);
        simulationService.refreshLiveBus(bus);
        transitGraphService.addOrUpdateBusRoute(bus);
        log.info("Demo bus {} turned around, now {}", s.busId, direction);
    }

    private static double randomSpeed(BusState s) {
        double min = s.express ? EXPRESS_MIN_KMH : CITY_MIN_KMH;
        double max = s.express ? EXPRESS_MAX_KMH : CITY_MAX_KMH;
        return ThreadLocalRandom.current().nextDouble(min, max);
    }
}
