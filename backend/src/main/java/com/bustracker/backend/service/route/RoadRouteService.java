package com.bustracker.backend.service.route;

import com.bustracker.backend.client.GoogleRoutesClient;
import com.bustracker.backend.client.OsrmRoutesClient;
import com.bustracker.backend.entity.RouteLocation;
import com.bustracker.backend.util.PolylineDecoder;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.List;

/**
 * Road path for a bus route, computed on the server so clients can't supply their own geometry.
 * Google Routes first (server key), then OSRM. Never straight lines: if both fail the caller gets null.
 */
@Service
public class RoadRouteService {

    private static final Logger log = LoggerFactory.getLogger(RoadRouteService.class);

    /** Encoded polyline, length in metres, and typical duration in seconds (null when unknown). */
    public record RoadRoute(String encodedPolyline, int distanceMeters, Integer durationSeconds, String source) {}

    private final GoogleRoutesClient googleRoutesClient;
    private final OsrmRoutesClient osrmRoutesClient;

    public RoadRouteService(GoogleRoutesClient googleRoutesClient, OsrmRoutesClient osrmRoutesClient) {
        this.googleRoutesClient = googleRoutesClient;
        this.osrmRoutesClient = osrmRoutesClient;
    }

    /** @param stops start, stops in between (in order), end; at least two */
    public RoadRoute computeRoute(List<RouteLocation> stops) {
        if (stops == null || stops.size() < 2) return null;
        RouteLocation first = stops.get(0);
        RouteLocation last = stops.get(stops.size() - 1);
        List<RouteLocation> middle = stops.subList(1, stops.size() - 1);

        GoogleRoutesClient.RoadRoute google = googleRoutesClient.computeRoute(
                new GoogleRoutesClient.LatLngPoint(first.getLatitude(), first.getLongitude()),
                middle.stream().map(s -> new GoogleRoutesClient.LatLngPoint(s.getLatitude(), s.getLongitude())).toList(),
                new GoogleRoutesClient.LatLngPoint(last.getLatitude(), last.getLongitude()));
        if (google != null) {
            return new RoadRoute(google.encodedPolyline(), google.distanceMeters(), google.durationSeconds(), "google");
        }

        String osrm = osrmRoutesClient.computeEncodedRoadPolyline(
                new OsrmRoutesClient.LatLngPoint(first.getLatitude(), first.getLongitude()),
                middle.stream().map(s -> new OsrmRoutesClient.LatLngPoint(s.getLatitude(), s.getLongitude())).toList(),
                new OsrmRoutesClient.LatLngPoint(last.getLatitude(), last.getLongitude()));
        if (osrm != null && !osrm.isBlank()) {
            return new RoadRoute(osrm, (int) Math.round(lengthMeters(osrm)), null, "osrm");
        }

        log.warn("No road route found for {} stops (Google and OSRM both failed)", stops.size());
        return null;
    }

    private static double lengthMeters(String encoded) {
        List<PolylineDecoder.LatLng> pts = new ArrayList<>(PolylineDecoder.decode(encoded));
        double meters = 0;
        for (int i = 1; i < pts.size(); i++) {
            PolylineDecoder.LatLng a = pts.get(i - 1);
            PolylineDecoder.LatLng b = pts.get(i);
            double dLat = Math.toRadians(b.latitude() - a.latitude());
            double dLng = Math.toRadians(b.longitude() - a.longitude());
            double h = Math.sin(dLat / 2) * Math.sin(dLat / 2)
                    + Math.cos(Math.toRadians(a.latitude())) * Math.cos(Math.toRadians(b.latitude()))
                    * Math.sin(dLng / 2) * Math.sin(dLng / 2);
            meters += 6371000.0 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
        }
        return meters;
    }
}
