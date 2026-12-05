// Demo buses are seeded and driven by the backend (ids "MOCK-BUS-...") so a fresh deployment has buses
// to show. Visitors must be able to tell them from real registered buses wherever a bus appears.

const DEMO_ID_PREFIX = "MOCK-BUS-";

export const DEMO_BUS_EXPLANATION =
  "Simulated demo bus, not a real registered bus. It shows how RouteSync works.";

/** True for a demo bus: a bus object (id / mock flag) or a journey leg (busId). */
export function isDemoBus(busOrLeg) {
  if (!busOrLeg) return false;
  if (busOrLeg.mock === true) return true;
  const id = busOrLeg.id ?? busOrLeg.busId;
  return typeof id === "string" && id.startsWith(DEMO_ID_PREFIX);
}
