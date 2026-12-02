package com.bustracker.backend.service.bus;

import com.bustracker.backend.client.GoogleRoutesClient;
import com.bustracker.backend.config.ServiceArea;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Traffic-aware driving time from a live bus to a passenger's stop, from Google with the server key.
 * The bus position always comes from live tracking, never from the caller. Answers are shared for
 * CACHE_MS per (bus, stop area), so passengers waiting at the same stop cost one Google call.
 */
@Service
public class TrafficEtaService {

    private static final Logger log = LoggerFactory.getLogger(TrafficEtaService.class);
    static final long CACHE_MS = 25_000L;

    private record Cached(Double minutes, long atMs) {}

    private final GoogleRoutesClient googleRoutesClient;
    private final BusSimulationService simulationService;
    private final ServiceArea serviceArea;
    private final Map<String, Cached> cache = new ConcurrentHashMap<>();

    public TrafficEtaService(GoogleRoutesClient googleRoutesClient, BusSimulationService simulationService,
                             ServiceArea serviceArea) {
        this.googleRoutesClient = googleRoutesClient;
        this.simulationService = simulationService;
        this.serviceArea = serviceArea;
    }

    /** Minutes with traffic, or null when the bus isn't live, the stop is invalid, or Google can't answer. */
    public Double minutesToStop(String busId, double stopLat, double stopLng) {
        if (busId == null || !serviceArea.contains(stopLat, stopLng) || !googleRoutesClient.isConfigured()) {
            return null;
        }
        BusSimulationService.LiveLocation bus = simulationService.getLiveLocation(busId);
        if (bus == null || !serviceArea.contains(bus.latitude(), bus.longitude())) {
            return null;
        }

        // ~110 m stop areas: everyone at the same stop shares one answer.
        String key = String.format(Locale.ROOT, "%s|%.3f|%.3f", busId, stopLat, stopLng);
        long now = System.currentTimeMillis();
        Cached cached = cache.get(key);
        if (cached != null && now - cached.atMs() < CACHE_MS) {
            log.debug("Traffic ETA cache hit {}", key);
            return cached.minutes();
        }

        Integer seconds = googleRoutesClient.computeTrafficDurationSeconds(
                new GoogleRoutesClient.LatLngPoint(bus.latitude(), bus.longitude()),
                new GoogleRoutesClient.LatLngPoint(stopLat, stopLng));
        Double minutes = seconds != null && seconds > 0 ? seconds / 60.0 : null;
        cache.put(key, new Cached(minutes, now));

        if (cache.size() > 20_000) {
            cache.entrySet().removeIf(e -> now - e.getValue().atMs() > CACHE_MS);
        }
        return minutes;
    }
}
