package com.bustracker.backend.service.bus;

import com.bustracker.backend.config.ServiceArea;
import com.bustracker.backend.dto.request.BusRegistrationRequest;
import com.bustracker.backend.exception.ApiException;
import org.springframework.stereotype.Component;

import java.util.List;

/**
 * Checks owner-supplied bus details before anything is stored or routed: required fields, sizes,
 * and that every stop is a real coordinate inside the service area.
 */
@Component
public class RouteStopsValidator {

    public static final int MAX_STOPS_IN_BETWEEN = 25;
    public static final int MAX_PLATE = 20;
    public static final int MAX_ROUTE_NUMBER = 10;
    public static final int MAX_NAME = 200;

    private final ServiceArea serviceArea;

    public RouteStopsValidator(ServiceArea serviceArea) {
        this.serviceArea = serviceArea;
    }

    public void validate(BusRegistrationRequest request) {
        if (request == null || isBlank(request.getPlateNumber()) || isBlank(request.getRouteNumber())
                || request.getOriginLocation() == null || request.getDestinationLocation() == null) {
            throw ApiException.badRequest("Plate number, route number, start and end are required.");
        }
        maxLength(request.getPlateNumber(), MAX_PLATE, "Plate number");
        maxLength(request.getRouteNumber(), MAX_ROUTE_NUMBER, "Route number");
        maxLength(request.getBusType(), 40, "Bus type");
        maxLength(request.getOriginCity(), MAX_NAME, "Start city");
        maxLength(request.getDestinationCity(), MAX_NAME, "End city");
        validateStops(request);
    }

    /** Stops only (route previews): start and end present, in the service area, a sensible number of stops. */
    public void validateStops(BusRegistrationRequest request) {
        if (request == null || request.getOriginLocation() == null || request.getDestinationLocation() == null) {
            throw ApiException.badRequest("A start and an end are required.");
        }
        checkStop(request.getOriginLocation(), "The start");
        checkStop(request.getDestinationLocation(), "The end");

        List<BusRegistrationRequest.RouteLocationRequest> middle = request.getMiddleStops();
        if (middle != null) {
            if (middle.size() > MAX_STOPS_IN_BETWEEN) {
                throw ApiException.badRequest("A route can have at most " + MAX_STOPS_IN_BETWEEN + " stops in between.");
            }
            for (int i = 0; i < middle.size(); i++) {
                if (middle.get(i) != null) checkStop(middle.get(i), "Stop " + (i + 1));
            }
        }
    }

    private void checkStop(BusRegistrationRequest.RouteLocationRequest stop, String label) {
        if (!serviceArea.contains(stop.getLatitude(), stop.getLongitude())) {
            throw ApiException.badRequest(label + " is outside the service area. Pick it from the search results or the map.");
        }
        maxLength(stop.getPlaceName(), MAX_NAME, label + " name");
        maxLength(stop.getCityName(), MAX_NAME, label + " city");
        maxLength(stop.getPlaceId(), MAX_NAME, label + " id");
    }

    private static void maxLength(String value, int max, String label) {
        if (value != null && value.trim().length() > max) {
            throw ApiException.badRequest(label + " is too long (max " + max + " characters).");
        }
    }

    private static boolean isBlank(String value) {
        return value == null || value.trim().isEmpty();
    }
}
