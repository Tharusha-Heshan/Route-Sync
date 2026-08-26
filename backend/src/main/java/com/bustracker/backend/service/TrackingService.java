package com.bustracker.backend.service;

import com.bustracker.backend.model.Bus;
import com.bustracker.backend.model.TrackingResponse;
import com.bustracker.backend.repository.BusRepository;
import org.springframework.stereotype.Service;

import java.util.List;

@Service
public class TrackingService {

    private final BusRepository busRepository;
    private final BusSimulationService simulationService;

    public TrackingService(BusRepository busRepository, BusSimulationService simulationService) {
        this.busRepository = busRepository;
        this.simulationService = simulationService;
    }

    public TrackingResponse findClosestBus(double userLat, double userLng, String routeNumber) {
        List<Bus> activeBuses = busRepository.findByActiveTrue();

        Bus closestBus = null;
        double minDistance = Double.MAX_VALUE;
        double closestSpeed = 30.0;

        for (Bus bus : activeBuses) {
            if (routeNumber == null || routeNumber.isBlank() || (bus.getRouteNumber() != null && bus.getRouteNumber().equalsIgnoreCase(routeNumber))) {
                var loc = simulationService.getLiveLocation(bus.getId());
                double busLat = (loc != null && loc.latitude() != 0) ? loc.latitude() : (bus.getOriginLocation() != null ? bus.getOriginLocation().getLatitude() : 0.0);
                double busLng = (loc != null && loc.longitude() != 0) ? loc.longitude() : (bus.getOriginLocation() != null ? bus.getOriginLocation().getLongitude() : 0.0);

                if (busLat != 0.0 || busLng != 0.0) {
                    double distance = calculateDistance(userLat, userLng, busLat, busLng);

                    if (distance < minDistance) {
                        minDistance = distance;
                        closestBus = bus;
                        closestSpeed = (loc != null && loc.speed() > 0) ? loc.speed() : 30.0;
                    }
                }
            }
        }

        if (closestBus == null) {
            return null;
        }

        double etaMinutes = (minDistance / closestSpeed) * 60.0;

        return new TrackingResponse(closestBus, Math.round(minDistance * 100.0) / 100.0, Math.round(etaMinutes * 100.0) / 100.0);
    }


    public double calculateDistance(double lat1, double lon1, double lat2, double lon2) {

        final int R = 6371;

        double dLat = Math.toRadians(lat2 - lat1);

        double dLon = Math.toRadians(lon2 - lon1);


        double a = Math.sin(dLat / 2) * Math.sin(dLat / 2)

                +

                Math.cos(Math.toRadians(lat1)) * Math.cos(Math.toRadians(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);


        return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    }
}