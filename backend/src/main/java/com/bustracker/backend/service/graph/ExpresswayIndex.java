package com.bustracker.backend.service.graph;

import com.bustracker.backend.service.mock.PolylineDecoder;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.uber.h3core.H3Core;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/**
 * Where buses cannot stop: Sri Lanka's expressways and their ramps.
 *
 * Geometry comes from OpenStreetMap (highway=motorway / motorway_link), bundled in
 * {@code expressways.json} by {@code scripts/fetch-expressways.mjs}.
 * Data © OpenStreetMap contributors, ODbL.
 *
 * A bus route point is "no stop" when it lies on that geometry as part of a continuous
 * run of at least {@link #MIN_RUN_METERS}. The run filter keeps normal-road buses that
 * merely pass under or over an expressway unaffected.
 */
@Component
public class ExpresswayIndex {

    private static final Logger log = LoggerFactory.getLogger(ExpresswayIndex.class);

    /** H3 resolution 11 cells are ~25 m across; with one ring of neighbours that is ~50 m tolerance. */
    static final int RESOLUTION = 11;
    static final double SAMPLE_STEP_METERS = 10.0;
    static final double MIN_RUN_METERS = 300.0;

    private final Set<String> cells = new HashSet<>();
    private H3Core h3;

    public ExpresswayIndex() {
        this("expressways.json");
    }

    /** Package-private for tests. */
    ExpresswayIndex(String resourceName) {
        try {
            h3 = H3Core.newInstance();
        } catch (IOException e) {
            log.error("[Expressway] H3 unavailable, expressway rules disabled", e);
            return;
        }
        try (InputStream in = ExpresswayIndex.class.getClassLoader().getResourceAsStream(resourceName)) {
            if (in == null) {
                log.warn("[Expressway] {} not found, expressway rules disabled", resourceName);
                return;
            }
            load(new ObjectMapper().readTree(in));
        } catch (IOException e) {
            log.error("[Expressway] Could not read {}", resourceName, e);
        }
    }

    private void load(JsonNode root) {
        int used = 0;
        int skipped = 0;
        Set<String> core = new HashSet<>();

        for (JsonNode way : root.path("ways")) {
            boolean link = way.path("link").asBoolean(false);
            String ref = way.path("ref").asText("");
            // A few ordinary national roads (A/B refs) are tagged motorway in OSM; buses stop on those.
            // Ramps keep their B refs (e.g. access roads) and stay included.
            if (!link && (ref.startsWith("A") || ref.startsWith("B"))) {
                skipped++;
                continue;
            }

            JsonNode coords = way.path("coords");
            for (int i = 0; i + 1 < coords.size(); i++) {
                double aLat = coords.get(i).get(0).asDouble();
                double aLng = coords.get(i).get(1).asDouble();
                double bLat = coords.get(i + 1).get(0).asDouble();
                double bLng = coords.get(i + 1).get(1).asDouble();
                double len = haversineMeters(aLat, aLng, bLat, bLng);
                int steps = Math.max(1, (int) Math.ceil(len / SAMPLE_STEP_METERS));
                for (int s = 0; s <= steps; s++) {
                    double t = (double) s / steps;
                    core.add(h3.latLngToCellAddress(aLat + (bLat - aLat) * t, aLng + (bLng - aLng) * t, RESOLUTION));
                }
            }
            used++;
        }

        for (String cell : core) {
            cells.addAll(h3.gridDisk(cell, 1));
        }
        log.info("[Expressway] Loaded {} expressway ways ({} skipped), {} cells", used, skipped, cells.size());
    }

    public boolean isLoaded() {
        return !cells.isEmpty();
    }

    /** True when the point lies on an expressway or ramp. */
    public boolean isOnExpressway(double lat, double lng) {
        if (h3 == null || cells.isEmpty()) return false;
        return cells.contains(h3.latLngToCellAddress(lat, lng, RESOLUTION));
    }

    /**
     * Per-vertex flags (in the polyline's stored order) marking where the bus cannot stop:
     * vertices on an expressway that belong to a continuous on-expressway run of at least 300 m.
     */
    public boolean[] noStopFlags(List<PolylineDecoder.LatLng> poly) {
        int n = poly == null ? 0 : poly.size();
        boolean[] flags = new boolean[n];
        if (n == 0 || cells.isEmpty()) return flags;

        boolean[] on = new boolean[n];
        for (int i = 0; i < n; i++) {
            on[i] = isOnExpressway(poly.get(i).latitude(), poly.get(i).longitude());
        }

        int i = 0;
        while (i < n) {
            if (!on[i]) {
                i++;
                continue;
            }
            int start = i;
            double runMeters = 0.0;
            while (i + 1 < n && on[i + 1]) {
                runMeters += haversineMeters(poly.get(i).latitude(), poly.get(i).longitude(),
                        poly.get(i + 1).latitude(), poly.get(i + 1).longitude());
                i++;
            }
            if (runMeters >= MIN_RUN_METERS) {
                for (int k = start; k <= i; k++) flags[k] = true;
            }
            i++;
        }
        return flags;
    }

    /** Inclusive [start, end] vertex ranges (stored polyline order) where the bus cannot stop. */
    public List<int[]> noStopRanges(List<PolylineDecoder.LatLng> poly) {
        return toRanges(noStopFlags(poly));
    }

    static List<int[]> toRanges(boolean[] flags) {
        List<int[]> ranges = new ArrayList<>();
        int i = 0;
        while (i < flags.length) {
            if (!flags[i]) {
                i++;
                continue;
            }
            int start = i;
            while (i + 1 < flags.length && flags[i + 1]) i++;
            ranges.add(new int[]{start, i});
            i++;
        }
        return ranges;
    }

    static double haversineMeters(double lat1, double lng1, double lat2, double lng2) {
        double r = 6371000.0;
        double dLat = Math.toRadians(lat2 - lat1);
        double dLng = Math.toRadians(lng2 - lng1);
        double a = Math.sin(dLat / 2) * Math.sin(dLat / 2)
                + Math.cos(Math.toRadians(lat1)) * Math.cos(Math.toRadians(lat2))
                * Math.sin(dLng / 2) * Math.sin(dLng / 2);
        return r * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    }
}
