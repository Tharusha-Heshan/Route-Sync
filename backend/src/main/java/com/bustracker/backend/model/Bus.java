package com.bustracker.backend.model;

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
}