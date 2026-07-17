package com.bustracker.backend.service;

import com.bustracker.backend.model.Bus;
import com.bustracker.backend.model.TrackingResponse;
import com.bustracker.backend.repository.BusRepository;
import org.springframework.stereotype.Service;

import java.util.List;

@Service
public class TrackingService {

    private final BusRepository busRepository;

    public TrackingService(BusRepository busRepository) {
        this.busRepository = busRepository;
    }

    public TrackingResponse findClosestBus(double userLat, double userLng, String routeId) {
        List<Bus> activeBuses = busRepository.findByActiveTrue();

        Bus closestBus = null;
        double minDistance = Double.MAX_VALUE;

        for (Bus bus : activeBuses) {
            if (bus.getRouteId() != null && bus.getRouteId().equals(routeId)) {
                double distance = calculateDistance(userLat, userLng, bus.getLatitude(), bus.getLongitude());
                if (distance < minDistance) {
                    minDistance = distance;
                    closestBus = bus;
                }
            }
        }

        if (closestBus == null) return null;

        // Uses the tracking bus speed or defaults to 30km/h if static
        double speed = closestBus.getSpeed() > 0 ? closestBus.getSpeed() : 30.0;
        double etaMinutes = (minDistance / speed) * 60.0;

        return new TrackingResponse(
                closestBus,
                Math.round(minDistance * 100.0) / 100.0,
                Math.round(etaMinutes * 100.0) / 100.0
        );
    }

    public double calculateDistance(double lat1, double lon1, double lat2, double lon2) {
        final int R = 6371; // Earth's radius in km
        double dLat = Math.toRadians(lat2 - lat1);
        double dLon = Math.toRadians(lon2 - lon1);

        double a = Math.sin(dLat / 2) * Math.sin(dLat / 2)
                + Math.cos(Math.toRadians(lat1)) * Math.cos(Math.toRadians(lat2))
                * Math.sin(dLon / 2) * Math.sin(dLon / 2);

        return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    }
}