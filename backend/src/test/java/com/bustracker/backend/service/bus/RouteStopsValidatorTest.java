package com.bustracker.backend.service.bus;

import com.bustracker.backend.config.ServiceArea;
import com.bustracker.backend.dto.request.BusRegistrationRequest;
import com.bustracker.backend.exception.ApiException;
import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

class RouteStopsValidatorTest {

    private final RouteStopsValidator validator = new RouteStopsValidator(new ServiceArea(5.7, 10.1, 79.4, 82.1));

    private static BusRegistrationRequest.RouteLocationRequest stop(double lat, double lng) {
        BusRegistrationRequest.RouteLocationRequest s = new BusRegistrationRequest.RouteLocationRequest();
        s.setLatitude(lat);
        s.setLongitude(lng);
        s.setPlaceName("Stop");
        return s;
    }

    private static BusRegistrationRequest validRequest() {
        BusRegistrationRequest r = new BusRegistrationRequest();
        r.setPlateNumber("NB-1234");
        r.setRouteNumber("138");
        r.setOriginLocation(stop(6.8485, 79.9229));       // Maharagama
        r.setDestinationLocation(stop(6.9340, 79.8476));  // Pettah
        r.setMiddleStops(new ArrayList<>(List.of(stop(6.8729, 79.8891))));
        return r;
    }

    @Test
    void acceptsAValidRoute() {
        assertDoesNotThrow(() -> validator.validate(validRequest()));
    }

    @Test
    void rejectsAStopOutsideTheServiceArea() {
        BusRegistrationRequest r = validRequest();
        r.setDestinationLocation(stop(51.5, -0.12)); // London
        ApiException e = assertThrows(ApiException.class, () -> validator.validate(r));
        assertTrue(e.getMessage().contains("outside the service area"));
    }

    @Test
    void rejectsTheNullIslandPlaceholder() {
        BusRegistrationRequest r = validRequest();
        r.setOriginLocation(stop(0, 0));
        assertThrows(ApiException.class, () -> validator.validate(r));
    }

    @Test
    void rejectsTooManyStops() {
        BusRegistrationRequest r = validRequest();
        List<BusRegistrationRequest.RouteLocationRequest> many = new ArrayList<>();
        for (int i = 0; i <= RouteStopsValidator.MAX_STOPS_IN_BETWEEN; i++) many.add(stop(6.9, 79.9));
        r.setMiddleStops(many);
        assertThrows(ApiException.class, () -> validator.validate(r));
    }

    @Test
    void rejectsOverlongNames() {
        BusRegistrationRequest r = validRequest();
        r.getOriginLocation().setPlaceName("x".repeat(RouteStopsValidator.MAX_NAME + 1));
        assertThrows(ApiException.class, () -> validator.validate(r));
        BusRegistrationRequest r2 = validRequest();
        r2.setPlateNumber("P".repeat(RouteStopsValidator.MAX_PLATE + 1));
        assertThrows(ApiException.class, () -> validator.validate(r2));
    }

    @Test
    void previewOnlyNeedsStops() {
        BusRegistrationRequest r = validRequest();
        r.setPlateNumber(null);
        r.setRouteNumber(null);
        assertDoesNotThrow(() -> validator.validateStops(r));
    }
}
