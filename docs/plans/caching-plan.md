# Caching plan for RouteSync (saved for later)

**Goal:** answer repeated requests from memory with identical responses, refreshing the moment data changes. Load balancing, hosting and the mock buses are out of scope.

**Approach**
- Spring Cache with Caffeine (in-process), switchable to Redis later.
- Two version counters go up on changes and are part of the cache keys: `graphVersion` on any route-graph change, `busDataVersion` on any bus write. Expiry times are only a safety net.

**Server caches**
1. **Journey plans:** key `graphVersion` + origin and destination rounded to 4 decimals, without the sort. Sort a copy per request. 10 min, 10k entries.
2. **Direct routes:** same as #1.
3. **Bus search:** key `busDataVersion` + cities. 30 s safety TTL. ETag from both versions, so unchanged 5 s polls get a `304`.
4. **City lists:** key `busDataVersion`. 10 min.
5. **Place search:** key is the normalised query. 7 days, 50k entries, successful answers only.
6. **Address lookup:** key is the coordinates rounded to 4 decimals. 30 days, 100k entries.
7. **Owner GPS ownership:** use the in-memory live bus registry, falling back to the database only for a bus that isn't sharing.

**Phone caches**
8. No refetch on sort change: `rankJourneyPlans` already sorts.
9. Reuse the last journey results for 2 min when returning to the tab.
10. Session cache for place-search suggestions.
11. Session cache for pin address lookups.

**Not cached:** live positions, per-passenger timing, `/my-bus`, Firebase token checks.

**Files**
- `pom.xml`: cache starter and Caffeine.
- New: `config/CacheConfig`, `service/cache/CacheVersions`, `service/transit/JourneyCache`.
- Changed: `TransitGraphService` (version bumps), `BusService`, `BusController` (ETag), `LocationSearchService`, `JourneyController`, `useJourneyPlanner.js`, `api/locations.js`, `lib/reverseGeocode.js`.

**Verify**
- `compare_planner.sh` gives identical results for each sort mode, and the cache hits.
- A route edit refreshes plans, and a sharing toggle refreshes the bus search.
- The bus search returns 304s.
- Nominatim isn't called again for repeat queries.
- A GPS update runs no SQL `select`.
- No network request on a sort change or on re-entering the tab.
- Tests and the build pass.
