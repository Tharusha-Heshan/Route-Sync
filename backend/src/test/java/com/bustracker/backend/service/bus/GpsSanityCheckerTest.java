package com.bustracker.backend.service.bus;

import com.bustracker.backend.config.ServiceArea;
import org.junit.jupiter.api.Test;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.ValueOperations;

import java.time.Duration;
import java.util.HashMap;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.*;

class GpsSanityCheckerTest {

    private final GpsSanityChecker checker =
            new GpsSanityChecker(new ServiceArea(5.7, 10.1, 79.4, 82.1), inMemoryRedis());
    private static final long T0 = 1_000_000L;

    @Test
    void acceptsNormalDriving() {
        assertNull(checker.check("bus", 6.9000, 79.8600, T0));
        // ~150 m in 10 s = 54 km/h
        assertNull(checker.check("bus", 6.9013, 79.8605, T0 + 10_000));
    }

    @Test
    void rejectsAJumpFasterThanABus() {
        assertNull(checker.check("bus", 6.9000, 79.8600, T0));
        // ~2.5 km in 30 s = 300 km/h
        assertNotNull(checker.check("bus", 6.9225, 79.8600, T0 + 30_000));
    }

    @Test
    void rejectedFixDoesNotMoveTheReference() {
        assertNull(checker.check("bus", 6.9000, 79.8600, T0));
        assertNotNull(checker.check("bus", 7.2000, 80.6000, T0 + 5_000)); // spoofed jump to Kandy
        // the next real fix near the original spot is still fine
        assertNull(checker.check("bus", 6.9005, 79.8602, T0 + 8_000));
    }

    @Test
    void acceptsAResumeAfterALongGap() {
        assertNull(checker.check("bus", 6.9000, 79.8600, T0));
        // 30 km away but 6 minutes later: treated as a fresh start (tunnel, phone restart)
        assertNull(checker.check("bus", 7.1700, 79.8600, T0 + 6 * 60_000));
    }

    @Test
    void rejectsPositionsOutsideTheServiceArea() {
        assertNotNull(checker.check("bus", 0, 0, T0));
        assertNotNull(checker.check("bus", 51.5, -0.12, T0));
    }

    @Test
    void resetForgetsTheLastFix() {
        assertNull(checker.check("bus", 6.9000, 79.8600, T0));
        checker.reset("bus");
        assertNull(checker.check("bus", 7.2000, 80.6000, T0 + 5_000));
    }

    /** A StringRedisTemplate whose get/set/delete use a plain map (expiry is not simulated). */
    @SuppressWarnings("unchecked")
    private static StringRedisTemplate inMemoryRedis() {
        Map<String, String> store = new HashMap<>();
        StringRedisTemplate redis = mock(StringRedisTemplate.class);
        ValueOperations<String, String> values = mock(ValueOperations.class);
        when(redis.opsForValue()).thenReturn(values);
        when(values.get(anyString())).thenAnswer(inv -> store.get(inv.<String>getArgument(0)));
        doAnswer(inv -> store.put(inv.getArgument(0), inv.getArgument(1)))
                .when(values).set(anyString(), anyString(), any(Duration.class));
        when(redis.delete(anyString())).thenAnswer(inv -> store.remove(inv.<String>getArgument(0)) != null);
        return redis;
    }
}
