package com.bustracker.backend.service.route;

import com.bustracker.backend.client.GoogleRoutesClient;
import com.bustracker.backend.client.OsrmRoutesClient;
import com.bustracker.backend.entity.RouteLocation;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

class RoadRouteServiceTest {

    private static final String ENCODED = "_p~iF~ps|U_ulLnnqC_mqNvxq`@"; // Google's documentation sample
    private final List<RouteLocation> stops = List.of(
            new RouteLocation(null, "A", "A", 6.8485, 79.9229),
            new RouteLocation(null, "B", "B", 6.9340, 79.8476));

    @Test
    void usesGoogleWhenItAnswers() {
        GoogleRoutesClient google = mock(GoogleRoutesClient.class);
        OsrmRoutesClient osrm = mock(OsrmRoutesClient.class);
        when(google.computeRoute(any(), any(), any())).thenReturn(new GoogleRoutesClient.RoadRoute(ENCODED, 1200, 300));

        RoadRouteService.RoadRoute route = new RoadRouteService(google, osrm).computeRoute(stops);

        assertEquals("google", route.source());
        assertEquals(1200, route.distanceMeters());
        verifyNoInteractions(osrm);
    }

    @Test
    void fallsBackToOsrmWhenGoogleFails() {
        GoogleRoutesClient google = mock(GoogleRoutesClient.class);
        OsrmRoutesClient osrm = mock(OsrmRoutesClient.class);
        when(google.computeRoute(any(), any(), any())).thenReturn(null);
        when(osrm.computeEncodedRoadPolyline(any(), any(), any())).thenReturn(ENCODED);

        RoadRouteService.RoadRoute route = new RoadRouteService(google, osrm).computeRoute(stops);

        assertEquals("osrm", route.source());
        assertEquals(ENCODED, route.encodedPolyline());
        assertTrue(route.distanceMeters() > 0, "length is measured from the polyline");
    }

    @Test
    void neverFallsBackToStraightLines() {
        GoogleRoutesClient google = mock(GoogleRoutesClient.class);
        OsrmRoutesClient osrm = mock(OsrmRoutesClient.class);
        when(google.computeRoute(any(), any(), any())).thenReturn(null);
        when(osrm.computeEncodedRoadPolyline(any(), any(), any())).thenReturn(null);

        assertNull(new RoadRouteService(google, osrm).computeRoute(stops));
    }
}
