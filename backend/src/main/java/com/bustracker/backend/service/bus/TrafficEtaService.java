package com.bustracker.backend.service.bus;

import com.bustracker.backend.client.GoogleRoutesClient;
import com.bustracker.backend.config.ServiceArea;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Service;

import java.time.Duration;
import java.util.Locale;

/**
 * Traffic-aware driving time from a live bus to a passenger's stop, from Google with the server key.
 * The bus position always comes from live tracking, never from the caller. Answers are shared for
 * CACHE_MS per (bus, stop area) in Redis, so passengers waiting at the same stop cost one Google call
 * whichever backend instance they reach. Off unless {@code app.traffic-eta.enabled=true} (needs a Google
 * key with billing); while off, passengers see the app's distance-based estimates.
 */
@Service
public class TrafficEtaService {

    private static final Logger log = LoggerFactory.getLogger(TrafficEtaService.class);
    static final long CACHE_MS = 25_000L;
    private static final String NO_ANSWER = "none";

    private final GoogleRoutesClient googleRoutesClient;
    private final BusSimulationService simulationService;
    private final ServiceArea serviceArea;
    private final StringRedisTemplate redis;

    @Value("${app.traffic-eta.enabled:false}")
    private boolean enabled;

    public TrafficEtaService(GoogleRoutesClient googleRoutesClient, BusSimulationService simulationService,
                             ServiceArea serviceArea, StringRedisTemplate redis) {
        this.googleRoutesClient = googleRoutesClient;
        this.simulationService = simulationService;
        this.serviceArea = serviceArea;
        this.redis = redis;
    }

    /** Minutes with traffic, or null when the bus isn't live, the stop is invalid, or Google can't answer. */
    public Double minutesToStop(String busId, double stopLat, double stopLng) {
        if (!enabled || busId == null || !serviceArea.contains(stopLat, stopLng) || !googleRoutesClient.isConfigured()) {
            return null;
        }
        BusSimulationService.LiveLocation bus = simulationService.getLiveLocation(busId);
        if (bus == null || !serviceArea.contains(bus.latitude(), bus.longitude())) {
            return null;
        }

        // ~110 m stop areas: everyone at the same stop shares one answer.
        String key = String.format(Locale.ROOT, "eta:%s|%.3f|%.3f", busId, stopLat, stopLng);
        String cached = redis.opsForValue().get(key);
        if (cached != null) {
            log.debug("Traffic ETA cache hit {}", key);
            return NO_ANSWER.equals(cached) ? null : Double.valueOf(cached);
        }

        Integer seconds = googleRoutesClient.computeTrafficDurationSeconds(
                new GoogleRoutesClient.LatLngPoint(bus.latitude(), bus.longitude()),
                new GoogleRoutesClient.LatLngPoint(stopLat, stopLng));
        Double minutes = seconds != null && seconds > 0 ? seconds / 60.0 : null;
        redis.opsForValue().set(key, minutes == null ? NO_ANSWER : minutes.toString(), Duration.ofMillis(CACHE_MS));
        return minutes;
    }
}
