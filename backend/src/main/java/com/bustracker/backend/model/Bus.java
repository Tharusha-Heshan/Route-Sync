package com.bustracker.backend.model;

import jakarta.persistence.*;
import lombok.AllArgsConstructor;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import com.fasterxml.jackson.annotation.JsonIgnore;

import java.util.List;

@Entity
@Table(name = "buses")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
public class Bus {

    @Id
    private String id; // LIVE-XXXXXX

    @Column(nullable = false, unique = true)
    private String plateNumber;

    @Column(nullable = false)
    private String routeNumber;

    // Added to align with simulation and routing logic
    private String routeId;

    // Changed to nullable with a default value to prevent front-end crash
    @Column(nullable = true)
    private String busType = "Standard";

    @Column(nullable = false)
    private String originCity;

    @Column(nullable = false)
    private String destinationCity;

    private double latitude;
    private double longitude;

    // Added to support the real-time speed, direction, and status
    private double speed;
    private double heading;
    private String status = "ON_TIME";

    private boolean active;

    @ElementCollection
    @CollectionTable(
            name = "bus_route_stops",
            joinColumns = @JoinColumn(name = "bus_id")
    )
    private List<RouteStop> stops;

    @ElementCollection
    @CollectionTable(
            name = "bus_route_path",
            joinColumns = @JoinColumn(name = "bus_id")
    )
    private List<LatLng> path;

    @OneToOne
    @JoinColumn(
            name = "owner_id",
            referencedColumnName = "firebaseUid",
            unique = true,
            nullable = false
    )
    @JsonIgnore
    private Owner owner;
}