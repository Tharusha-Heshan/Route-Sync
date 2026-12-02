package com.bustracker.backend.service.bus;

import com.bustracker.backend.config.ServiceArea;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.*;

class GpsSanityCheckerTest {

    private final GpsSanityChecker checker = new GpsSanityChecker(new ServiceArea(5.7, 10.1, 79.4, 82.1));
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
}
