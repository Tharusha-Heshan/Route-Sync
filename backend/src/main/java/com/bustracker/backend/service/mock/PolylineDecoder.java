package com.bustracker.backend.service.mock;

import java.util.ArrayList;
import java.util.List;

public class PolylineDecoder {

    public record LatLng(double latitude, double longitude) {}

    public static List<LatLng> decode(String encoded) {
        List<LatLng> poly = new ArrayList<>();
        if (encoded == null || encoded.isEmpty()) {
            return poly;
        }

        int index = 0;
        int len = encoded.length();
        int lat = 0;
        int lng = 0;

        while (index < len) {
            int b;
            int shift = 0;
            int result = 0;
            do {
                b = encoded.charAt(index++) - 63;
                result |= (b & 0x1f) << shift;
                shift += 5;
            } while (b >= 0x20);
            int dlat = ((result & 1) != 0 ? ~(result >> 1) : (result >> 1));
            lat += dlat;

            shift = 0;
            result = 0;
            do {
                b = encoded.charAt(index++) - 63;
                result |= (b & 0x1f) << shift;
                shift += 5;
            } while (b >= 0x20);
            int dlng = ((result & 1) != 0 ? ~(result >> 1) : (result >> 1));
            lng += dlng;

            poly.add(new LatLng(lat / 1e5, lng / 1e5));
        }

        return poly;
    }

    public static String encode(List<LatLng> points) {
        if (points == null || points.isEmpty()) {
            return "";
        }

        StringBuilder encoded = new StringBuilder();
        int prevLat = 0;
        int prevLng = 0;

        for (LatLng p : points) {
            int lat = (int) Math.round(p.latitude() * 1e5);
            int lng = (int) Math.round(p.longitude() * 1e5);

            encodeSignedNumber(encoded, lat - prevLat);
            encodeSignedNumber(encoded, lng - prevLng);

            prevLat = lat;
            prevLng = lng;
        }

        return encoded.toString();
    }

    private static void encodeSignedNumber(StringBuilder sb, int num) {
        int sgnNum = num < 0 ? ~(num << 1) : (num << 1);
        encodeNumber(sb, sgnNum);
    }

    private static void encodeNumber(StringBuilder sb, int num) {
        while (num >= 0x20) {
            int nextValue = (0x20 | (num & 0x1f)) + 63;
            sb.append((char) nextValue);
            num >>= 5;
        }
        sb.append((char) (num + 63));
    }

    public static double computeHeading(LatLng from, LatLng to) {
        double lat1 = Math.toRadians(from.latitude());
        double lon1 = Math.toRadians(from.longitude());
        double lat2 = Math.toRadians(to.latitude());
        double lon2 = Math.toRadians(to.longitude());

        double dLon = lon2 - lon1;
        double y = Math.sin(dLon) * Math.cos(lat2);
        double x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
        double initialBearing = Math.atan2(y, x);

        return (Math.toDegrees(initialBearing) + 360.0) % 360.0;
    }
}
