package com.bustracker.backend.service.graph;

import com.bustracker.backend.service.mock.PolylineDecoder.LatLng;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;

import java.io.InputStream;
import java.util.ArrayList;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

/** Runs without Spring or a database: ./mvnw test -Dtest=ExpresswayIndexTest */
class ExpresswayIndexTest {

    private static ExpresswayIndex index;

    @BeforeAll
    static void load() {
        index = new ExpresswayIndex("expressways.json");
        assertTrue(index.isLoaded(), "expressways.json should load");
    }

    @Test
    void pointsOnExpresswaysAreFlagged() {
        assertTrue(index.isOnExpressway(6.941927, 79.973145), "E02 mainline at the Kaduwela interchange");
        assertTrue(index.isOnExpressway(6.810663, 79.984941), "E01 mainline near Kottawa");
    }

    @Test
    void ordinaryRoadsAreNotFlagged() {
        assertFalse(index.isOnExpressway(6.9353, 79.9840), "Kaduwela town on the Kandy road");
        assertFalse(index.isOnExpressway(6.7730, 79.8816), "Moratuwa");
        assertFalse(index.isOnExpressway(6.9040, 79.9555), "Malabe");
    }

    @Test
    void roadCrossingUnderTheExpresswayIsNotANoStopSection() {
        // An 800 m road crossing E02 roughly at right angles, 1 km from the nearest ramp.
        double cLat = 6.9134, cLng = 79.982608;
        double perpLat = -0.000217, perpLng = 0.000552; // perpendicular to the expressway here
        double norm = Math.hypot(perpLat, perpLng);
        double degPerMeter = 1.0 / 111_139.0;
        List<LatLng> crossing = new ArrayList<>();
        for (int m = -400; m <= 400; m += 20) {
            double k = m * degPerMeter / norm;
            crossing.add(new LatLng(cLat + perpLat * k, cLng + perpLng * k));
        }

        assertTrue(index.noStopRanges(crossing).isEmpty(), "a short pass under the expressway must not block stops");
    }

    @Test
    void routeAlongTheExpresswayBecomesOneNoStopSection() throws Exception {
        List<LatLng> run = longestE02MainlineWay();
        assertTrue(run.size() > 10);

        // Approach from an ordinary road, run along E02, leave onto an ordinary road.
        List<LatLng> route = new ArrayList<>();
        route.add(new LatLng(6.9040, 79.9555)); // Malabe
        route.addAll(run);
        route.add(new LatLng(6.9353, 79.9840)); // Kaduwela town

        List<int[]> ranges = index.noStopRanges(route);
        assertEquals(1, ranges.size(), "one continuous no-stop section");
        assertEquals(1, ranges.get(0)[0], "starts where the route joins the expressway");
        assertEquals(route.size() - 2, ranges.get(0)[1], "ends where the route leaves it");

        boolean[] flags = index.noStopFlags(route);
        assertFalse(flags[0], "can board in Malabe");
        assertFalse(flags[route.size() - 1], "can get off in Kaduwela town");
    }

    private static List<LatLng> longestE02MainlineWay() throws Exception {
        try (InputStream in = ExpresswayIndexTest.class.getClassLoader().getResourceAsStream("expressways.json")) {
            JsonNode best = null;
            for (JsonNode way : new ObjectMapper().readTree(in).path("ways")) {
                boolean e02 = way.path("ref").asText("").matches("E0*2");
                if (e02 && !way.path("link").asBoolean() && (best == null || way.path("coords").size() > best.path("coords").size())) {
                    best = way;
                }
            }
            assertNotNull(best, "an E02 mainline way");
            List<LatLng> pts = new ArrayList<>();
            for (JsonNode c : best.path("coords")) pts.add(new LatLng(c.get(0).asDouble(), c.get(1).asDouble()));
            return pts;
        }
    }
}
