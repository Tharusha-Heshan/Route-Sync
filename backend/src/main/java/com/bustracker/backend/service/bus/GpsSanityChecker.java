package com.bustracker.backend.service.bus;

import com.bustracker.backend.config.ServiceArea;
import org.springframework.stereotype.Component;

import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Rejects owner GPS fixes that can't be real: outside the service area, or implying a speed no bus
 * reaches since the last accepted fix. Long gaps (tunnel, phone restart) are accepted as a fresh start.
 */
@Component
public class GpsSanityChecker {

    public static final double MAX_SPEED_KMH = 150.0;
    public static final long RESUME_AFTER_MS = 5 * 60 * 1000L;

    private record Fix(double lat, double lng, long atMs) {}

    private final ServiceArea serviceArea;
    private final Map<String, Fix> lastAccepted = new ConcurrentHashMap<>();

    public GpsSanityChecker(ServiceArea serviceArea) {
        this.serviceArea = serviceArea;
    }

    /** @return null when the fix is accepted (and remembered), otherwise the reason it was rejected */
    public String check(String busId, double lat, double lng, long nowMs) {
        if (!serviceArea.contains(lat, lng)) {
            return "This position is outside the service area.";
        }
        Fix previous = lastAccepted.get(busId);
        if (previous != null) {
            long dtMs = nowMs - previous.atMs();
            if (dtMs > 0 && dtMs < RESUME_AFTER_MS) {
                double km = distanceMeters(previous.lat(), previous.lng(), lat, lng) / 1000.0;
                double kmh = km / (dtMs / 3_600_000.0);
                // Ignore tiny moves: GPS jitter over a fraction of a second can look fast.
                if (km > 0.05 && kmh > MAX_SPEED_KMH) {
                    return "This position jumps too far from the last one to be real.";
                }
            }
        }
        lastAccepted.put(busId, new Fix(lat, lng, nowMs));
        return null;
    }

    public void reset(String busId) {
        if (busId != null) lastAccepted.remove(busId);
    }

    private static double distanceMeters(double lat1, double lng1, double lat2, double lng2) {
        double dLat = Math.toRadians(lat2 - lat1);
        double dLng = Math.toRadians(lng2 - lng1);
        double h = Math.sin(dLat / 2) * Math.sin(dLat / 2)
                + Math.cos(Math.toRadians(lat1)) * Math.cos(Math.toRadians(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
        return 6371000.0 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
    }
}
