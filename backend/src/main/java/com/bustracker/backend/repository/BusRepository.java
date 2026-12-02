package com.bustracker.backend.repository;

import com.bustracker.backend.entity.Bus;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public interface BusRepository extends JpaRepository<Bus, String> {

    List<Bus> findByActiveTrue();

    @org.springframework.data.jpa.repository.Modifying
    @org.springframework.transaction.annotation.Transactional
    @Query("DELETE FROM Bus b WHERE b.id = :id")
    int deleteBusDirectly(String id);

    @Query("""
        SELECT b FROM Bus b
        WHERE (
            (b.active = true
             AND (
                (COALESCE(b.travelDirection, 'FORWARD') = 'FORWARD'
                 AND LOWER(b.originLocation.cityName) = LOWER(:originCity)
                 AND LOWER(b.destinationLocation.cityName) = LOWER(:destinationCity))
                OR
                (b.travelDirection = 'REVERSE'
                 AND LOWER(b.destinationLocation.cityName) = LOWER(:originCity)
                 AND LOWER(b.originLocation.cityName) = LOWER(:destinationCity))
             ))
            OR
            (b.active = false
             AND b.nextDepartureTime IS NOT NULL
             AND TRIM(b.nextDepartureTime) != ''
             AND (
                (COALESCE(b.nextTripDirection, 'FORWARD') = 'FORWARD'
                 AND LOWER(b.originLocation.cityName) = LOWER(:originCity)
                 AND LOWER(b.destinationLocation.cityName) = LOWER(:destinationCity))
                OR
                (b.nextTripDirection = 'REVERSE'
                 AND LOWER(b.destinationLocation.cityName) = LOWER(:originCity)
                 AND LOWER(b.originLocation.cityName) = LOWER(:destinationCity))
             ))
        )
    """)
    List<Bus> findActiveBusesByDirectionalRoute(String originCity, String destinationCity);

    List<Bus> findByActiveTrueAndOriginLocation_CityNameIgnoreCaseAndDestinationLocation_CityNameIgnoreCase(
            String originCity,
            String destinationCity
    );

    @Query("""
        SELECT DISTINCT city FROM (
            SELECT b.originLocation.cityName AS city FROM Bus b WHERE b.originLocation.cityName IS NOT NULL
            UNION
            SELECT b.destinationLocation.cityName AS city FROM Bus b WHERE b.destinationLocation.cityName IS NOT NULL
        ) ORDER BY city
    """)
    List<String> findDistinctActiveOriginCities();

    @Query("""
        SELECT DISTINCT city FROM (
            SELECT b.destinationLocation.cityName AS city FROM Bus b WHERE b.destinationLocation.cityName IS NOT NULL
            UNION
            SELECT b.originLocation.cityName AS city FROM Bus b WHERE b.originLocation.cityName IS NOT NULL
        ) ORDER BY city
    """)
    List<String> findDistinctActiveDestinationCities();

    Optional<Bus> findByOwnerFirebaseUid(String ownerUid);
}