package com.bustracker.backend.repository;

import com.bustracker.backend.entity.Bus;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public interface BusRepository extends JpaRepository<Bus, String> {

    List<Bus> findByActiveTrue();

    Optional<Bus> findByOwnerFirebaseUid(String ownerUid);
}