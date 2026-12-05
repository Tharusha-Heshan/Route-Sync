package com.bustracker.backend.service.bus;

import com.bustracker.backend.dto.request.BusRegistrationRequest;
import com.bustracker.backend.entity.Bus;
import com.bustracker.backend.entity.Owner;
import com.bustracker.backend.entity.RouteLocation;
import com.bustracker.backend.entity.RouteWaypoint;
import com.bustracker.backend.exception.ApiException;
import com.bustracker.backend.repository.BusRepository;
import com.bustracker.backend.repository.OwnerRepository;
import com.bustracker.backend.service.route.RoadRouteService;
import com.bustracker.backend.service.transit.TransitGraphService;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * Owner bus lifecycle and passenger bus search. Every change to a route keeps the three copies in
 * step: the database, live tracking memory (BusSimulationService) and the transit graph.
 */
@Service
public class BusService {

    private final BusRepository busRepository;
    private final OwnerRepository ownerRepository;
    private final BusSimulationService simulationService;
    private final TransitGraphService transitGraphService;
    private final RouteDeviationMonitor routeDeviationMonitor;
    private final RouteStopsValidator routeStopsValidator;
    private final RoadRouteService roadRouteService;
    private final GpsSanityChecker gpsSanityChecker;
    private final ObjectMapper objectMapper = new ObjectMapper();

    public BusService(
            BusRepository busRepository,
            OwnerRepository ownerRepository,
            BusSimulationService simulationService,
            TransitGraphService transitGraphService,
            RouteDeviationMonitor routeDeviationMonitor,
            RouteStopsValidator routeStopsValidator,
            RoadRouteService roadRouteService,
            GpsSanityChecker gpsSanityChecker
    ) {
        this.busRepository = busRepository;
        this.ownerRepository = ownerRepository;
        this.simulationService = simulationService;
        this.transitGraphService = transitGraphService;
        this.routeDeviationMonitor = routeDeviationMonitor;
        this.routeStopsValidator = routeStopsValidator;
        this.roadRouteService = roadRouteService;
        this.gpsSanityChecker = gpsSanityChecker;
    }

    // -------------------------------------------------
    // Passenger search
    // -------------------------------------------------

    public List<Bus> findActiveBuses() {
        return busRepository.findByActiveTrue();
    }

    /**
     * Where each searchable bus starts and ends its trip, as [start city, end city], one entry per distinct
     * pair. Find a bus looks for a specific bus, so only a bus's own start and end can be picked.
     */
    public List<List<String>> findTripEnds() {
        java.util.LinkedHashSet<List<String>> pairs = new java.util.LinkedHashSet<>();
        for (Bus bus : busRepository.findAll()) {
            List<String> ends = tripEnds(bus);
            if (ends != null) pairs.add(ends);
        }
        return new ArrayList<>(pairs);
    }

    /**
     * Buses whose trip starts at origin and ends at destination: live buses in their current direction, and
     * buses that are not live but have a next departure, in the direction of that trip.
     */
    public List<Bus> searchBuses(String origin, String destination) {
        String from = origin.trim();
        String to = destination.trim();
        List<Bus> buses = new ArrayList<>();
        for (Bus bus : busRepository.findAll()) {
            List<String> ends = tripEnds(bus);
            if (ends != null && ends.get(0).equalsIgnoreCase(from) && ends.get(1).equalsIgnoreCase(to)) {
                buses.add(bus);
            }
        }

        // Tell the app where each bus cannot stop (expressway sections) along its stored route.
        for (Bus bus : buses) {
            bus.setNoStopRanges(transitGraphService.getNoStopRanges(bus.getId()));
            bus.setNoStopPathPoints(transitGraphService.getRoutePointCount(bus.getId()));
        }
        return buses;
    }

    /**
     * Stop cities of a searchable bus in the order it visits them, or an empty list when the bus is neither live
     * nor scheduled. Live buses use their current direction; scheduled ones the direction of their next trip.
     */
    private static List<String> citiesInTravelOrder(Bus bus) {
        String direction;
        if (bus.isActive()) {
            direction = bus.getTravelDirection();
        } else if (!isBlank(bus.getNextDepartureTime())) {
            direction = bus.getNextTripDirection();
        } else {
            return List.of();
        }

        List<RouteLocation> stops = new ArrayList<>();
        stops.add(bus.getOriginLocation());
        if (bus.getWaypoints() != null) {
            bus.getWaypoints().stream()
                    .sorted(java.util.Comparator.comparingInt(RouteWaypoint::getOrderIndex))
                    .forEach(w -> stops.add(w.getLocation()));
        }
        stops.add(bus.getDestinationLocation());
        if ("REVERSE".equalsIgnoreCase(direction)) java.util.Collections.reverse(stops);

        List<String> cities = new ArrayList<>();
        for (RouteLocation stop : stops) {
            String city = stop != null && stop.getCityName() != null ? stop.getCityName().trim() : "";
            if (city.isEmpty()) continue;
            // Several stops in one city count once
            if (!cities.isEmpty() && cities.get(cities.size() - 1).equalsIgnoreCase(city)) continue;
            cities.add(city);
        }
        return cities;
    }

    /** [start city, end city] of a searchable bus's trip, or null when it has none (or both ends are one city). */
    private static List<String> tripEnds(Bus bus) {
        List<String> cities = citiesInTravelOrder(bus);
        if (cities.size() < 2) return null;
        String start = cities.get(0);
        String end = cities.get(cities.size() - 1);
        return start.equalsIgnoreCase(end) ? null : List.of(start, end);
    }

    // -------------------------------------------------
    // Owner: load and register
    // -------------------------------------------------

    public Map<String, Object> getOwnerBus(String ownerUid) {
        Bus bus = busRepository.findByOwnerFirebaseUid(ownerUid)
                .orElseThrow(() -> ApiException.notFound("No bus registered for this owner."));
        return buildBusResponse(bus);
    }

    public Map<String, Object> registerBus(String ownerUid, String ownerEmail, BusRegistrationRequest request) {
        routeStopsValidator.validate(request);

        Owner owner = ownerRepository.findById(ownerUid)
                .orElseGet(() -> ownerRepository.save(new Owner(ownerUid, ownerEmail)));

        // One bus per owner
        if (busRepository.findByOwnerFirebaseUid(ownerUid).isPresent()) {
            throw ApiException.badRequest("Each owner account is limited to one bus.");
        }

        RouteLocation originLocation = convertLocation(request.getOriginLocation());
        RouteLocation destinationLocation = convertLocation(request.getDestinationLocation());
        if (originLocation == null || destinationLocation == null) {
            throw ApiException.badRequest("Invalid origin or destination location.");
        }
        if (!isBlank(request.getOriginCity())) originLocation.setCityName(request.getOriginCity().trim());
        if (!isBlank(request.getDestinationCity())) destinationLocation.setCityName(request.getDestinationCity().trim());

        // Stops in between; orderIndex 1 = first waypoint
        List<RouteWaypoint> waypoints = new ArrayList<>();
        if (request.getMiddleStops() != null) {
            for (int i = 0; i < request.getMiddleStops().size(); i++) {
                RouteLocation waypointLocation = convertLocation(request.getMiddleStops().get(i));
                if (waypointLocation != null) {
                    waypoints.add(new RouteWaypoint(waypointLocation, i + 1));
                }
            }
        }

        String busId = "LIVE-" + UUID.randomUUID().toString().substring(0, 8);

        Bus bus = new Bus();
        bus.setId(busId);
        bus.setPlateNumber(request.getPlateNumber().trim());
        bus.setRouteNumber(request.getRouteNumber().trim());
        bus.setBusType(isBlank(request.getBusType()) ? "Standard" : request.getBusType().trim());
        bus.setOriginLocation(originLocation);
        bus.setDestinationLocation(destinationLocation);
        bus.setWaypoints(waypoints);
        applyServerRoute(bus, requireRoadRoute(routeStops(originLocation, waypoints, destinationLocation)));
        bus.setActive(true);
        bus.setOwner(owner);

        busRepository.save(bus);

        // Live tracking and the in-memory transit graph
        simulationService.registerLiveBus(bus, ownerUid);
        transitGraphService.addOrUpdateBusRoute(bus);

        // The first live position is the start of the route (memory/WebSocket only).
        simulationService.updateLiveBusLocation(busId, originLocation.getLatitude(), originLocation.getLongitude(), 0, 0);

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
        return response;
    }

    // -------------------------------------------------
    // Owner: change an owned bus (ownership already checked)
    // -------------------------------------------------

    /** Turns location sharing on or off; with active == null it toggles. Returns the new state. */
    public boolean setActive(Bus bus, String ownerUid, Boolean active) {
        boolean activeState = active != null ? active : !bus.isActive();
        bus.setActive(activeState);
        busRepository.save(bus);

        // A new sharing session starts the off-route and GPS checks from scratch.
        routeDeviationMonitor.reset(bus.getId());
        gpsSanityChecker.reset(bus.getId());

        if (!activeState) {
            // Stop broadcasting this bus.
            simulationService.removeBus(bus.getId());
        } else {
            // Back into live memory, starting at the origin until the owner's GPS reports in.
            simulationService.registerLiveBus(bus, ownerUid);
            if (bus.getOriginLocation() != null) {
                simulationService.updateLiveBusLocation(bus.getId(),
                        bus.getOriginLocation().getLatitude(), bus.getOriginLocation().getLongitude(), 0, 0);
            }
        }
        return activeState;
    }

    /** Switches between FORWARD (origin -> destination) and REVERSE. */
    public Map<String, Object> switchDirection(Bus bus, String ownerUid, String direction) {
        if (!"FORWARD".equalsIgnoreCase(direction) && !"REVERSE".equalsIgnoreCase(direction)) {
            direction = "FORWARD";
        }
        bus.setTravelDirection(direction.toUpperCase());
        busRepository.save(bus);

        if (bus.isActive()) {
            simulationService.registerLiveBus(bus, ownerUid);
        }
        transitGraphService.addOrUpdateBusRoute(bus);

        boolean reverse = "REVERSE".equalsIgnoreCase(bus.getTravelDirection());
        String originCity = bus.getOriginLocation() != null ? bus.getOriginLocation().getCityName() : null;
        String destinationCity = bus.getDestinationLocation() != null ? bus.getDestinationLocation().getCityName() : null;

        Map<String, Object> response = new HashMap<>();
        response.put("status", "direction_updated");
        response.put("travelDirection", bus.getTravelDirection());
        response.put("originCity", reverse && bus.getDestinationLocation() != null ? destinationCity : originCity);
        response.put("destinationCity", reverse && bus.getOriginLocation() != null ? originCity : destinationCity);
        return response;
    }

    /**
     * Edits the bus details and route. The client sends the road polyline and H3 cells only when
     * the stops changed; otherwise the stored ones are kept so no new Google Routes call is needed.
     */
    @Transactional
    public Map<String, Object> updateRoute(Bus bus, String ownerUid, BusRegistrationRequest request) {
        routeStopsValidator.validate(request);

        RouteLocation originLocation = convertLocation(request.getOriginLocation());
        RouteLocation destinationLocation = convertLocation(request.getDestinationLocation());
        if (!isValidCoordinate(originLocation) || !isValidCoordinate(destinationLocation)) {
            throw ApiException.badRequest("Pick the start and end from the search results.");
        }
        if (!isBlank(request.getOriginCity())) originLocation.setCityName(request.getOriginCity().trim());
        if (!isBlank(request.getDestinationCity())) destinationLocation.setCityName(request.getDestinationCity().trim());

        List<RouteWaypoint> waypoints = new ArrayList<>();
        if (request.getMiddleStops() != null) {
            int order = 1;
            for (BusRegistrationRequest.RouteLocationRequest stop : request.getMiddleStops()) {
                RouteLocation loc = convertLocation(stop);
                if (isValidCoordinate(loc)) {
                    waypoints.add(new RouteWaypoint(loc, order++));
                }
            }
        }

        // Recompute the road only when the stops moved (renames and plate changes reuse the stored path).
        List<RouteLocation> newStops = routeStops(originLocation, waypoints, destinationLocation);
        boolean stopsChanged = !stopsKey(newStops).equals(stopsKey(currentStops(bus)));
        RoadRouteService.RoadRoute newRoute = (stopsChanged || isBlank(bus.getRoutePolyline()))
                ? requireRoadRoute(newStops)
                : null;

        bus.setPlateNumber(request.getPlateNumber().trim());
        bus.setRouteNumber(request.getRouteNumber().trim());
        if (!isBlank(request.getBusType())) bus.setBusType(request.getBusType().trim());
        bus.setOriginLocation(originLocation);
        bus.setDestinationLocation(destinationLocation);
        // Mutate the managed collection instead of replacing it so Hibernate rewrites the rows cleanly.
        if (bus.getWaypoints() == null) {
            bus.setWaypoints(waypoints);
        } else {
            bus.getWaypoints().clear();
            bus.getWaypoints().addAll(waypoints);
        }

        if (newRoute != null) {
            applyServerRoute(bus, newRoute);
        }

        busRepository.save(bus);

        // Refresh the live copy without jumping the bus back to its start.
        if (bus.isActive()) {
            BusSimulationService.LiveLocation previous = simulationService.getLiveLocation(bus.getId());
            simulationService.registerLiveBus(bus, ownerUid);
            if (previous != null) {
                simulationService.updateLiveBusLocation(bus.getId(),
                        previous.latitude(), previous.longitude(), previous.speed(), previous.heading());
            }
        }

        transitGraphService.addOrUpdateBusRoute(bus);
        routeDeviationMonitor.reset(bus.getId());

        return buildBusResponse(bus);
    }

    /** Next scheduled departure shown to passengers while the bus is not sharing its location. */
    public Map<String, Object> setNextTrip(Bus bus, String ownerUid, Map<String, String> payload) {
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

        // Refresh live memory only for an active bus; an inactive one stays off live tracking.
        if (bus.isActive()) {
            simulationService.registerLiveBus(bus, ownerUid);
        }

        return Map.of(
                "status", "next_trip_updated",
                "nextDepartureTime", bus.getNextDepartureTime() != null ? bus.getNextDepartureTime() : "",
                "nextTripDirection", bus.getNextTripDirection() != null ? bus.getNextTripDirection() : ""
        );
    }

    /**
     * Owner GPS update. Also checks the bus is still on its route: when it has stayed well away for
     * a while (the driver most likely forgot to stop sharing after the last trip), sharing stops.
     */
    public Map<String, Object> updateLocation(Bus bus, Map<String, Object> payload) {
        String id = bus.getId();
        if (!bus.isActive()) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Location sharing turned off for this bus.",
                    Map.of("active", false));
        }

        double latitude = Double.parseDouble(String.valueOf(payload.get("latitude")));
        double longitude = Double.parseDouble(String.valueOf(payload.get("longitude")));
        Double accuracy = parseOptionalDouble(payload.get("accuracy"));

        String rejected = gpsSanityChecker.check(id, latitude, longitude, System.currentTimeMillis());
        if (rejected != null) {
            throw new ApiException(HttpStatus.UNPROCESSABLE_ENTITY, rejected, Map.of("rejected", true, "active", true));
        }

        RouteDeviationMonitor.Result deviation =
                routeDeviationMonitor.check(bus, latitude, longitude, accuracy, System.currentTimeMillis());

        if (deviation.status() == RouteDeviationMonitor.Status.LEFT_ROUTE) {
            bus.setActive(false);
            busRepository.save(bus);
            simulationService.removeBus(id);
            routeDeviationMonitor.reset(id);
            return Map.of(
                    "status", "auto-stopped",
                    "active", false,
                    "reason", "left-route",
                    "offRouteMeters", Math.round(deviation.distanceMeters()));
        }

        simulationService.updateLiveBusLocation(id, latitude, longitude);

        Map<String, Object> response = new HashMap<>();
        response.put("status", "ok");
        response.put("active", true);
        response.put("routeStatus", deviation.status().name());
        if (deviation.distanceMeters() >= 0) {
            response.put("offRouteMeters", Math.round(deviation.distanceMeters()));
        }
        if (deviation.status() == RouteDeviationMonitor.Status.OFF_ROUTE) {
            response.put("autoStopInSeconds", deviation.secondsUntilStop());
        }
        return response;
    }

    /** Removes the bus everywhere: live memory, off-route state, owner link and database row. */
    @Transactional
    public void deleteBus(Bus bus) {
        simulationService.removeBus(bus.getId());
        routeDeviationMonitor.reset(bus.getId());
        gpsSanityChecker.reset(bus.getId());

        Owner owner = bus.getOwner();
        if (owner != null) {
            owner.setBus(null);
            ownerRepository.save(owner);
        }

        // Element collections such as waypoints are removed by Hibernate too.
        busRepository.delete(bus);
        busRepository.flush();
    }

    // -------------------------------------------------
    // Helpers
    // -------------------------------------------------

    private Map<String, Object> buildBusResponse(Bus bus) {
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
        return response;
    }

    // -------------------------------------------------
    // Server-side route geometry
    // -------------------------------------------------

    /** Road path preview for the owner's form; nothing is stored. */
    public Map<String, Object> previewRoute(BusRegistrationRequest request) {
        routeStopsValidator.validateStops(request);
        List<RouteLocation> stops = new ArrayList<>();
        stops.add(convertLocation(request.getOriginLocation()));
        if (request.getMiddleStops() != null) {
            for (BusRegistrationRequest.RouteLocationRequest s : request.getMiddleStops()) {
                RouteLocation loc = convertLocation(s);
                if (loc != null) stops.add(loc);
            }
        }
        stops.add(convertLocation(request.getDestinationLocation()));

        RoadRouteService.RoadRoute route = requireRoadRoute(stops);
        Map<String, Object> response = new HashMap<>();
        response.put("encodedPolyline", route.encodedPolyline());
        response.put("distanceMeters", route.distanceMeters());
        response.put("durationSeconds", route.durationSeconds());
        return response;
    }

    private RoadRouteService.RoadRoute requireRoadRoute(List<RouteLocation> stops) {
        RoadRouteService.RoadRoute route = roadRouteService.computeRoute(stops);
        if (route == null) {
            throw new ApiException(HttpStatus.BAD_GATEWAY, "Could not find a road route between these stops. Check the stops and try again.");
        }
        return route;
    }

    private void applyServerRoute(Bus bus, RoadRouteService.RoadRoute route) {
        bus.setRoutePolyline(route.encodedPolyline());
        bus.setH3Cells(toH3Json(transitGraphService.computeH3Cells(route.encodedPolyline())));
    }

    private static List<RouteLocation> routeStops(RouteLocation origin, List<RouteWaypoint> waypoints, RouteLocation destination) {
        List<RouteLocation> stops = new ArrayList<>();
        stops.add(origin);
        for (RouteWaypoint wp : waypoints) {
            if (wp.getLocation() != null) stops.add(wp.getLocation());
        }
        stops.add(destination);
        return stops;
    }

    private static List<RouteLocation> currentStops(Bus bus) {
        List<RouteWaypoint> waypoints = bus.getWaypoints() == null ? List.of() : new ArrayList<>(bus.getWaypoints());
        waypoints = new ArrayList<>(waypoints);
        waypoints.sort((a, b) -> Integer.compare(a.getOrderIndex(), b.getOrderIndex()));
        return routeStops(bus.getOriginLocation(), waypoints, bus.getDestinationLocation());
    }

    /** Stop identity by position (6 decimals), so renaming a stop doesn't count as a route change. */
    private static String stopsKey(List<RouteLocation> stops) {
        StringBuilder sb = new StringBuilder();
        for (RouteLocation s : stops) {
            if (s == null) continue;
            sb.append(String.format(java.util.Locale.ROOT, "%.6f,%.6f|", s.getLatitude(), s.getLongitude()));
        }
        return sb.toString();
    }

    private String toH3Json(List<String> cells) {
        if (cells == null || cells.isEmpty()) return null;
        try {
            return objectMapper.writeValueAsString(cells);
        } catch (Exception ignored) {
            return null;
        }
    }

    private RouteLocation convertLocation(BusRegistrationRequest.RouteLocationRequest request) {
        if (request == null) {
            return null;
        }
        return new RouteLocation(request.getPlaceId(), request.getPlaceName(), request.getCityName(),
                request.getLatitude(), request.getLongitude());
    }

    private boolean isValidCoordinate(RouteLocation loc) {
        return loc != null
                && Double.isFinite(loc.getLatitude()) && Double.isFinite(loc.getLongitude())
                && !(loc.getLatitude() == 0 && loc.getLongitude() == 0);
    }

    private Double parseOptionalDouble(Object value) {
        if (value == null) return null;
        try {
            double d = Double.parseDouble(String.valueOf(value));
            return Double.isFinite(d) ? d : null;
        } catch (NumberFormatException e) {
            return null;
        }
    }

    static boolean isBlank(String value) {
        return value == null || value.trim().isEmpty();
    }
}
