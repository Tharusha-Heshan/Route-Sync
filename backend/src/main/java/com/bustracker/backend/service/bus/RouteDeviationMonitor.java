package com.bustracker.backend.service.bus;

import com.bustracker.backend.entity.Bus;
import com.bustracker.backend.service.transit.TransitGraphService;
import com.bustracker.backend.util.PolylineDecoder.LatLng;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Service;

import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Watches owner GPS updates and tells the caller when a sharing bus has clearly left its route,
 * e.g. the driver forgot to stop sharing and is driving home after work.
 *
 * Rules, chosen so GPS noise, a short detour or a road closure never switch sharing off:
 *  - Only armed once the bus has been on its route (within ON_ROUTE_M) since sharing started, so
 *    turning sharing on at home or at a depot before driving to the route is fine.
 *  - Off route means more than OFF_ROUTE_M from the route line, on a reading whose accuracy is
 *    good enough to trust.
 *  - Sharing stops after OFF_ROUTE_GRACE_MS of continuous off-route readings. Any reading back
 *    within ON_ROUTE_M resets the timer; readings in between keep the current state.
 *
 * The armed / off-route state is kept in Redis, so it holds whichever backend instance a reading reaches.
 */
@Service
public class RouteDeviationMonitor {

    public static final double OFF_ROUTE_M = 500.0;
    public static final double ON_ROUTE_M = 250.0;
    public static final long OFF_ROUTE_GRACE_MS = 3 * 60 * 1000L;
    private static final double MAX_TRUSTED_ACCURACY_M = 150.0;
    private static final Duration STATE_TTL = Duration.ofHours(12);

    public enum Status { NOT_ARMED, ON_ROUTE, OFF_ROUTE, LEFT_ROUTE, UNKNOWN }

    public record Result(Status status, double distanceMeters, long secondsUntilStop) {}

    private record State(boolean armed, long offRouteSince) {
        static final State FRESH = new State(false, -1);
    }

    private record CachedRoute(String polyline, List<LatLng> points) {}

    private final TransitGraphService transitGraphService;
    private final StringRedisTemplate redis;
    // Decoded route lines: derived from the stored polyline, so each instance keeps its own copy.
    private final Map<String, CachedRoute> routes = new ConcurrentHashMap<>();

    public RouteDeviationMonitor(TransitGraphService transitGraphService, StringRedisTemplate redis) {
        this.transitGraphService = transitGraphService;
        this.redis = redis;
    }

    /** Forget everything about a bus: call when sharing is turned on/off, the route changes or the bus is removed. */
    public void reset(String busId) {
        if (busId == null) return;
        redis.delete(stateKey(busId));
        routes.remove(busId);
    }

    /**
     * @param accuracyMeters reported GPS accuracy, or null when unknown
     */
    public Result check(Bus bus, double lat, double lng, Double accuracyMeters, long nowMs) {
        List<LatLng> route = routePoints(bus);
        if (route.size() < 2) {
            return new Result(Status.UNKNOWN, -1, -1);
        }

        double distance = distanceToRouteMeters(route, lat, lng);
        State state = loadState(bus.getId());
        boolean trusted = accuracyMeters == null || accuracyMeters <= MAX_TRUSTED_ACCURACY_M;

        if (distance <= ON_ROUTE_M) {
            saveState(bus.getId(), new State(true, -1), state);
            return new Result(Status.ON_ROUTE, distance, -1);
        }
        if (!state.armed()) {
            return new Result(Status.NOT_ARMED, distance, -1);
        }
        if (distance > OFF_ROUTE_M && trusted) {
            long since = state.offRouteSince() < 0 ? nowMs : state.offRouteSince();
            saveState(bus.getId(), new State(true, since), state);
            long remaining = OFF_ROUTE_GRACE_MS - (nowMs - since);
            if (remaining <= 0) {
                return new Result(Status.LEFT_ROUTE, distance, 0);
            }
            return new Result(Status.OFF_ROUTE, distance, (remaining + 999) / 1000);
        }
        // Between the two limits, or an inaccurate reading: keep whatever state we were in.
        if (state.offRouteSince() >= 0) {
            long remaining = Math.max(1, OFF_ROUTE_GRACE_MS - (nowMs - state.offRouteSince()));
            return new Result(Status.OFF_ROUTE, distance, (remaining + 999) / 1000);
        }
        return new Result(Status.ON_ROUTE, distance, -1);
    }

    private static String stateKey(String busId) {
        return "route-dev:" + busId;
    }

    /** Stored as "armed,offRouteSince". */
    private State loadState(String busId) {
        String value = redis.opsForValue().get(stateKey(busId));
        if (value == null) return State.FRESH;
        String[] parts = value.split(",");
        try {
            return new State(Boolean.parseBoolean(parts[0]), Long.parseLong(parts[1]));
        } catch (RuntimeException e) {
            return State.FRESH;
        }
    }

    private void saveState(String busId, State next, State current) {
        if (next.equals(current)) return;
        redis.opsForValue().set(stateKey(busId), next.armed() + "," + next.offRouteSince(), STATE_TTL);
    }

    private List<LatLng> routePoints(Bus bus) {
        String polyline = bus.getRoutePolyline() == null ? "" : bus.getRoutePolyline();
        CachedRoute cached = routes.get(bus.getId());
        if (cached != null && cached.polyline().equals(polyline)) {
            return cached.points();
        }
        List<LatLng> points = transitGraphService.resolvePolylinePoints(bus);
        routes.put(bus.getId(), new CachedRoute(polyline, points));
        return points;
    }

    /** Shortest distance from a point to a polyline, in metres (local flat projection, fine at city scale). */
    static double distanceToRouteMeters(List<LatLng> route, double lat, double lng) {
        final double metersPerDegLat = 111_320.0;
        final double metersPerDegLng = 111_320.0 * Math.cos(Math.toRadians(lat));
        double best = Double.MAX_VALUE;

        double ax = (route.get(0).longitude() - lng) * metersPerDegLng;
        double ay = (route.get(0).latitude() - lat) * metersPerDegLat;
        for (int i = 1; i < route.size(); i++) {
            double bx = (route.get(i).longitude() - lng) * metersPerDegLng;
            double by = (route.get(i).latitude() - lat) * metersPerDegLat;
            double dx = bx - ax;
            double dy = by - ay;
            double lenSq = dx * dx + dy * dy;
            double t = lenSq == 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / lenSq));
            double px = ax + t * dx;
            double py = ay + t * dy;
            best = Math.min(best, Math.sqrt(px * px + py * py));
            ax = bx;
            ay = by;
        }
        return best;
    }
}
