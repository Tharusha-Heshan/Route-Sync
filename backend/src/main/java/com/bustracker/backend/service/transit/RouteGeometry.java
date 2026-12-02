package com.bustracker.backend.service.transit;

import com.bustracker.backend.entity.Bus;
import com.bustracker.backend.entity.RouteWaypoint;
import com.bustracker.backend.util.PolylineDecoder;
import java.util.*;

/**
 * Stateless distance and polyline helpers shared by the transit graph and the route planners.
 * Vertex indexes follow the stored polyline order; REVERSE buses walk it backwards.
 */
public final class RouteGeometry {

    private RouteGeometry() {
    }

    public static boolean isDownstream(String travelDirection, int fromIdx, int toIdx) {
        if ("REVERSE".equalsIgnoreCase(travelDirection)) {
            return toIdx < fromIdx;
        }
        return toIdx > fromIdx;
    }

    public static boolean isDownstreamVertex(String travelDirection, int fromVertex, int toVertex) {
        if ("REVERSE".equalsIgnoreCase(travelDirection)) {
            return toVertex < fromVertex;
        }
        return toVertex > fromVertex;
    }

    /**
     * Slices polyline points between start and end index (handling both forward and reverse).
     */
    public static List<PolylineDecoder.LatLng> slicePolyline(List<PolylineDecoder.LatLng> fullPoly, int startIndex, int endIndex) {
        if (fullPoly == null || fullPoly.isEmpty()) return Collections.emptyList();
        int s = Math.max(0, Math.min(startIndex, fullPoly.size() - 1));
        int e = Math.max(0, Math.min(endIndex, fullPoly.size() - 1));

        List<PolylineDecoder.LatLng> slice = new ArrayList<>();
        if (s <= e) {
            for (int i = s; i <= e; i++) slice.add(fullPoly.get(i));
        } else {
            for (int i = s; i >= e; i--) slice.add(fullPoly.get(i));
        }
        return slice;
    }

    /**
     * Finds vertex index closest to target coordinate.
     */
    public static int findClosestVertex(List<PolylineDecoder.LatLng> points, double targetLat, double targetLng) {
        if (points == null || points.isEmpty()) return -1;
        double minDist = Double.MAX_VALUE;
        int bestIdx = 0;
        for (int i = 0; i < points.size(); i++) {
            double d = haversineMeters(targetLat, targetLng, points.get(i).latitude(), points.get(i).longitude());
            if (d < minDist) {
                minDist = d;
                bestIdx = i;
            }
        }
        return bestIdx;
    }

    /**
     * Computes road distance along a polyline slice.
     */
    /**
     * Road distance from where the bus starts its trip to the given vertex, following the travel
     * direction (REVERSE buses start at the last stored vertex).
     */
    public static int metersFromRouteStart(List<PolylineDecoder.LatLng> poly, String travelDirection, int vertex) {
        if (poly == null || poly.size() < 2 || vertex < 0) return 0;
        int startIndex = "REVERSE".equalsIgnoreCase(travelDirection) ? poly.size() - 1 : 0;
        return (int) Math.round(computePolylineDistanceMeters(slicePolyline(poly, startIndex, vertex)));
    }

    public static double computePolylineDistanceMeters(List<PolylineDecoder.LatLng> points) {
        if (points == null || points.size() < 2) return 0.0;
        double total = 0.0;
        for (int i = 0; i < points.size() - 1; i++) {
            total += haversineMeters(points.get(i).latitude(), points.get(i).longitude(),
                    points.get(i + 1).latitude(), points.get(i + 1).longitude());
        }
        return total;
    }

    /**
     * Checks if a polyline re-visits a point later in its progression (excluding the initial departure segment).
     */
    public static boolean polylineRevisitsPointLater(List<PolylineDecoder.LatLng> poly, double lat, double lng, double thresholdMeters, double minDistanceIntoSliceMeters) {
        if (poly == null || poly.size() < 2) return false;
        double accumulated = 0.0;
        for (int i = 0; i < poly.size() - 1; i++) {
            accumulated += haversineMeters(poly.get(i).latitude(), poly.get(i).longitude(),
                    poly.get(i + 1).latitude(), poly.get(i + 1).longitude());
            if (accumulated >= minDistanceIntoSliceMeters) {
                double d = haversineMeters(poly.get(i + 1).latitude(), poly.get(i + 1).longitude(), lat, lng);
                if (d <= thresholdMeters) {
                    return true;
                }
            }
        }
        return false;
    }

    /**
     * Checks if two polyline slices overlap along the same road corridor in OPPOSITE travel directions.
     */
    public static boolean hasOppositeCorridorOverlap(List<PolylineDecoder.LatLng> slice1, List<PolylineDecoder.LatLng> slice2, double minOverlapMeters) {
        if (slice1 == null || slice2 == null || slice1.size() < 2 || slice2.size() < 2) return false;

        int firstI = -1, firstJ = -1;
        int lastI = -1, lastJ = -1;
        int matchCount = 0;

        // Cheap degree-box pre-filter before haversine: a point more than ~100 m away in latitude
        // or longitude can't be within the 90 m buffer. Keeps results identical, skips most trig.
        final double latTol = 0.0009; // ~100 m
        double minLat = Double.MAX_VALUE, maxLat = -Double.MAX_VALUE, minLng = Double.MAX_VALUE, maxLng = -Double.MAX_VALUE;
        for (PolylineDecoder.LatLng p : slice2) {
            minLat = Math.min(minLat, p.latitude());
            maxLat = Math.max(maxLat, p.latitude());
            minLng = Math.min(minLng, p.longitude());
            maxLng = Math.max(maxLng, p.longitude());
        }
        double maxAbsLat = Math.max(Math.abs(minLat), Math.abs(maxLat));
        final double lngTol = latTol / Math.max(0.01, Math.cos(Math.toRadians(Math.min(89.0, maxAbsLat + 1.0))));

        for (int i = 0; i < slice1.size(); i++) {
            PolylineDecoder.LatLng pt1 = slice1.get(i);
            int bestJ = -1;
            double minDist = 90.0; // 90m buffer for dual carriageways / opposite lane separation

            double lat1 = pt1.latitude();
            double lng1 = pt1.longitude();
            if (lat1 < minLat - latTol || lat1 > maxLat + latTol || lng1 < minLng - lngTol || lng1 > maxLng + lngTol) {
                continue; // nowhere near slice2 at all
            }

            for (int j = 0; j < slice2.size(); j++) {
                PolylineDecoder.LatLng pt2 = slice2.get(j);
                if (Math.abs(pt2.latitude() - lat1) > latTol || Math.abs(pt2.longitude() - lng1) > lngTol) continue;
                double d = haversineMeters(lat1, lng1, pt2.latitude(), pt2.longitude());
                if (d < minDist) {
                    minDist = d;
                    bestJ = j;
                }
            }

            if (bestJ != -1) {
                matchCount++;
                if (firstI == -1) {
                    firstI = i;
                    firstJ = bestJ;
                }
                lastI = i;
                lastJ = bestJ;
            }
        }

        // If multiple matches found and progression in slice2 is reversed relative to slice1
        if (matchCount >= 3 && firstI != -1 && lastI > firstI && firstJ > lastJ) {
            double overlapDist = computePolylineDistanceMeters(slice1.subList(firstI, lastI + 1));
            return overlapDist >= minOverlapMeters;
        }

        return false;
    }

    /**
     * Resolves human-friendly road point name:
     * If near a known origin/destination/waypoint landmark (<1500m), formats as "Near [City] (Route [No])".
     * Otherwise, formats transparently as "Route [No] [PointType]" without inventing fictitious intermediate stops.
     */
    public static String findRoadPointName(Bus bus, double lat, double lng, String routeNumber, String pointType) {
        if (bus == null) {
            return "Route " + (routeNumber != null ? routeNumber : "") + " " + pointType;
        }

        String bestName = null;
        double minDistance = Double.MAX_VALUE;

        if (bus.getOriginLocation() != null) {
            double d = haversineMeters(lat, lng, bus.getOriginLocation().getLatitude(), bus.getOriginLocation().getLongitude());
            if (d < minDistance) {
                minDistance = d;
                String city = bus.getOriginLocation().getCityName();
                String place = bus.getOriginLocation().getPlaceName();
                bestName = (city != null && !city.isBlank()) ? city : place;
            }
        }

        if (bus.getDestinationLocation() != null) {
            double d = haversineMeters(lat, lng, bus.getDestinationLocation().getLatitude(), bus.getDestinationLocation().getLongitude());
            if (d < minDistance) {
                minDistance = d;
                String city = bus.getDestinationLocation().getCityName();
                String place = bus.getDestinationLocation().getPlaceName();
                bestName = (city != null && !city.isBlank()) ? city : place;
            }
        }

        if (bus.getWaypoints() != null) {
            for (RouteWaypoint wp : bus.getWaypoints()) {
                if (wp.getLocation() != null) {
                    double d = haversineMeters(lat, lng, wp.getLocation().getLatitude(), wp.getLocation().getLongitude());
                    if (d < minDistance) {
                        minDistance = d;
                        String city = wp.getLocation().getCityName();
                        String place = wp.getLocation().getPlaceName();
                        bestName = (city != null && !city.isBlank()) ? city : place;
                    }
                }
            }
        }

        if (bestName != null && minDistance < 1500) {
            return "Near " + bestName + " (Route " + (routeNumber != null ? routeNumber : "") + ")";
        }

        return "Route " + (routeNumber != null ? routeNumber : "") + " " + pointType;
    }

    public static double haversineMeters(double lat1, double lng1, double lat2, double lng2) {
        final double R = 6371000;
        double dLat = Math.toRadians(lat2 - lat1);
        double dLng = Math.toRadians(lng2 - lng1);
        double a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
                Math.cos(Math.toRadians(lat1)) * Math.cos(Math.toRadians(lat2)) *
                        Math.sin(dLng / 2) * Math.sin(dLng / 2);
        return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    }
}
