package com.bustracker.backend.entity;

import com.fasterxml.jackson.annotation.JsonIgnore;
import jakarta.persistence.*;
import lombok.*;

import java.util.List;

@Entity
@Table(name = "buses")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
public class Bus {

    @Id
    private String id;

    @Column(nullable = false, unique = true)
    private String plateNumber;

    @Column(nullable = false)
    private String routeNumber;

    @Column(nullable = true)
    private String busType = "Standard";

    // Exact starting location + city label
    @Embedded
    @AttributeOverrides({
            @AttributeOverride(
                    name = "placeId",
                    column = @Column(name = "origin_place_id")
            ),
            @AttributeOverride(
                    name = "placeName",
                    column = @Column(name = "origin_place_name")
            ),
            @AttributeOverride(
                    name = "cityName",
                    column = @Column(name = "origin_city_name")
            ),
            @AttributeOverride(
                    name = "latitude",
                    column = @Column(name = "origin_latitude")
            ),
            @AttributeOverride(
                    name = "longitude",
                    column = @Column(name = "origin_longitude")
            )
    })
    private RouteLocation originLocation;

    // Exact destination location + city label
    @Embedded
    @AttributeOverrides({
            @AttributeOverride(
                    name = "placeId",
                    column = @Column(name = "destination_place_id")
            ),
            @AttributeOverride(
                    name = "placeName",
                    column = @Column(name = "destination_place_name")
            ),
            @AttributeOverride(
                    name = "cityName",
                    column = @Column(name = "destination_city_name")
            ),
            @AttributeOverride(
                    name = "latitude",
                    column = @Column(name = "destination_latitude")
            ),
            @AttributeOverride(
                    name = "longitude",
                    column = @Column(name = "destination_longitude")
            )
    })
    private RouteLocation destinationLocation;

    @ElementCollection(fetch = FetchType.EAGER)
    @CollectionTable(
            name = "bus_route_waypoints",
            joinColumns = @JoinColumn(name = "bus_id")
    )
    private List<RouteWaypoint> waypoints;

    private boolean active;

    // Direction of travel: "FORWARD" (origin -> destination) or "REVERSE" (destination -> origin)
    @Column(nullable = false)
    private String travelDirection = "FORWARD";

    // Optional next scheduled trip departure time (e.g. "16:30" or ISO timestamp)
    @Column(nullable = true)
    private String nextDepartureTime;

    // Next scheduled trip travel direction
    @Column(nullable = true)
    private String nextTripDirection = "REVERSE";

    // Pre-computed road route polyline (JSON serialized array of {latitude, longitude})
    @Column(name = "route_polyline", columnDefinition = "TEXT", nullable = true)
    private String routePolyline;

    // Pre-computed ordered H3 hexagon cell IDs along this route at Resolution 9
    @Column(name = "h3_cells", columnDefinition = "TEXT", nullable = true)
    private String h3Cells;

    // Owner relationship
    @OneToOne
    @JoinColumn(
            name = "owner_id",
            referencedColumnName = "firebaseUid",
            unique = true,
            nullable = false
    )
    @JsonIgnore
    private Owner owner;

    // Not stored. Filled in API responses: inclusive [start, end] indices into the stored route
    // polyline where the bus cannot stop (expressways), and the polyline's point count.
    @Transient
    private List<int[]> noStopRanges;

    @Transient
    private Integer noStopPathPoints;

    public boolean isMock() {
        return this.id != null && this.id.startsWith("MOCK-BUS-");
    }
}