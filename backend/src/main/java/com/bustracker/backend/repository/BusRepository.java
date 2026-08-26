package com.bustracker.backend.repository;

import com.bustracker.backend.model.Bus;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public interface BusRepository extends JpaRepository<Bus, String> {

    List<Bus> findByActiveTrue();

    List<Bus> findByActiveTrueAndOriginLocation_CityNameIgnoreCaseAndDestinationLocation_CityNameIgnoreCase(
            String originCity,
            String destinationCity
    );

    @Query("""
        SELECT DISTINCT b.originLocation.cityName
        FROM Bus b
        WHERE b.active = true
          AND b.originLocation.cityName IS NOT NULL
        ORDER BY b.originLocation.cityName
    """)
    List<String> findDistinctActiveOriginCities();

    @Query("""
        SELECT DISTINCT b.destinationLocation.cityName
        FROM Bus b
        WHERE b.active = true
          AND b.destinationLocation.cityName IS NOT NULL
        ORDER BY b.destinationLocation.cityName
    """)
    List<String> findDistinctActiveDestinationCities();

    Optional<Bus> findByOwnerFirebaseUid(String ownerUid);
}