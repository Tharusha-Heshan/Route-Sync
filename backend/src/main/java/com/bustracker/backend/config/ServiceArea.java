package com.bustracker.backend.config;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/** The area the service covers (defaults to Sri Lanka). Route stops and GPS fixes outside it are rejected. */
@Component
public class ServiceArea {

    private final double minLat;
    private final double maxLat;
    private final double minLng;
    private final double maxLng;

    public ServiceArea(
            @Value("${app.service-area.min-lat:5.7}") double minLat,
            @Value("${app.service-area.max-lat:10.1}") double maxLat,
            @Value("${app.service-area.min-lng:79.4}") double minLng,
            @Value("${app.service-area.max-lng:82.1}") double maxLng
    ) {
        this.minLat = minLat;
        this.maxLat = maxLat;
        this.minLng = minLng;
        this.maxLng = maxLng;
    }

    public boolean contains(double lat, double lng) {
        return Double.isFinite(lat) && Double.isFinite(lng)
                && lat >= minLat && lat <= maxLat && lng >= minLng && lng <= maxLng;
    }
}
