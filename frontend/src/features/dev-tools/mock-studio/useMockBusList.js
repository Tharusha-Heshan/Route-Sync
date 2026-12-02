import { useCallback, useEffect, useMemo, useState } from "react";
import { listMockBuses } from "@/api/mockBuses";

/** Seeded and studio-made buses carry mock=true (older rows only the MOCK-BUS- id prefix). */
export function isBusMock(bus) {
  return bus.mock === true || (bus.id && bus.id.startsWith("MOCK-BUS-"));
}

/** Every bus (mock and owner registered) for the studio list, with the filter and preview. */
export function useMockBusList() {
  // Active Mock & Owner Buses List State
  const [mockBuses, setMockBuses] = useState([]);
  const [mockBusesLoading, setMockBusesLoading] = useState(false);
  const [previewBus, setPreviewBus] = useState(null);
  const [busFilter, setBusFilter] = useState("all"); // 'all' | 'mock' | 'owner'
  const [confirmDeleteId, setConfirmDeleteId] = useState(null); // inline confirm state

  const filteredBuses = useMemo(() => {
    if (busFilter === "mock") return mockBuses.filter(isBusMock);
    if (busFilter === "owner") return mockBuses.filter((b) => !isBusMock(b));
    return mockBuses;
  }, [mockBuses, busFilter]);

  // Load existing mock buses
  const loadMockBuses = useCallback(async () => {
    setMockBusesLoading(true);
    try {
      const res = await listMockBuses();
      if (res.ok) {
        const data = await res.json();
        setMockBuses(Array.isArray(data) ? data : []);
      }
    } catch (err) {
      console.error("Failed to load mock buses:", err);
    } finally {
      setMockBusesLoading(false);
    }
  }, []);

  useEffect(() => {
    loadMockBuses();
  }, [loadMockBuses]);

  return {
    mockBuses,
    setMockBuses,
    mockBusesLoading,
    previewBus,
    setPreviewBus,
    busFilter,
    setBusFilter,
    confirmDeleteId,
    setConfirmDeleteId,
    filteredBuses,
    loadMockBuses,
  };
}
