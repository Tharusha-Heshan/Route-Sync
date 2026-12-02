# Move security-sensitive work from the browser to the backend

## Context
We reviewed what the frontend calculates. The server **trusts route data computed in the owner's browser**, and **passengers' browsers call Google, Nominatim and OSRM directly**. That's a security risk and an unbounded Google cost.

The user asked to implement the five agreed changes. Light per-passenger work stays on the phone: live timing, reachability, sorting and drawing.

Mock-bus features are dev-only and will be removed, so the mock studio is left untouched. That includes its own browser routing.

**Step 0** (first action after approval): save the two plans in the project, `docs/plans/caching-plan.md` (Appendix below, kept for later) and `docs/plans/frontend-to-backend-plan.md` (this plan).

## 1. Server computes and validates route geometry
Today the owner's browser runs `computeRoadRoute` (Google) and `computeH3CellsForPath`, and `BusService.registerBus` / `updateRoute` store `routePolyline` and `h3Cells` exactly as sent.

**Backend**
- **New `service/route/RoadRouteService`.**
  - `computeRoute(List<LatLng> stops)` returns `RoadRoute(encodedPolyline, distanceMeters, durationSeconds)`.
  - It tries `client/GoogleRoutesClient` first and falls back to `client/OsrmRoutesClient`.
  - It never uses straight lines for real buses: if both fail, the save is refused with 502 "Could not find a road route".
  - `GoogleRoutesClient` gets a `computeRoute` variant that also returns distance and duration. The field mask already asks for them.
- **New `service/bus/RouteStopsValidator`.**
  - Start and end required, and at most 25 stops in between.
  - Every coordinate finite and inside the service area. The service area comes from the new `app.service-area.min-lat/max-lat/min-lng/max-lng` properties, defaulting to Sri Lanka's bounding box.
  - Plate up to 20 characters, route number up to 10, place and city names up to 200, all trimmed.
- **`BusService` changes.**
  - `registerBus` and `updateRoute` ignore any client `routePolyline` or `h3Cells`.
  - `registerBus` validates, then calls `RoadRouteService`.
  - `updateRoute` recomputes the road only when the stop coordinates changed, so Google usage stays as it is today.
  - The server also computes the H3 cells, through a new public `TransitGraphService.computeH3Cells(encodedPolyline)` that reuses the cell logic of `resolveH3Cells`, and stores them.
  - `buildBusResponse` returns `h3Cells` too.
- **`dto/request/BusRegistrationRequest`:** remove `routePolyline` and `h3Cells`.
- **New `POST /api/buses/route-preview`** in `BusController`, for the owner's "Draw road path" button and the edit preview.
  - It requires an owner token. `FirebaseAuthFilter` already covers non-GET `/api/buses`, and `OwnerAuthService` adds the check.
  - Body: the stops. Response: `{encodedPolyline, distanceMeters, durationSeconds, h3Cells}`.
  - Rate limit: 30 per hour per owner.

**Frontend**
- `features/owner/components/OwnerDashboardPanel.jsx`: drop `computeRouteGeometry` and the `computeRoadRoute` / `computeH3CellsForPath` imports. Registration and edit send only the stops and show the polyline the server returns.
- `pages/OwnerDashboardPage.jsx`:
  - `handleSimulatePath` keeps using the stored polyline when present, and otherwise calls the preview endpoint through a new `api/buses.js#previewBusRoute`. The token comes from the `auth.currentUser` exported by `lib/firebase.js`.
  - The coverage overlay uses `h3Cells` from the server, with no browser H3 work.

## 2. Traffic arrival times from the server
Today `features/passenger/hooks/useTrafficEta.js` calls Google Routes from each passenger's browser, which needs the browser key to have the Routes API enabled.

**Backend**
- **New `controller/EtaController`:** `GET /api/eta/traffic?busId=&stopLat=&stopLng=`.
  - The bus's position comes from `BusSimulationService.getLiveLocation`. It's never taken from the client.
  - Google is called with `routingPreference: TRAFFIC_AWARE` through a new `GoogleRoutesClient.computeTrafficDurationSeconds(origin, dest)`.
- **Cache:** per (busId, stop rounded to 3 decimals, about 110 m), for 25 s, in a small TTL map. Passengers waiting at the same stop share one Google call.
- **Responses:** `{minutes}` on success, and 204 when the bus isn't live, Google isn't configured, or the call fails. The phone then keeps its distance-based estimate, as it does today.
- **Rate limit:** 60 per minute per client IP.

**Frontend**
- `useTrafficEta` keeps its interface and its 20 s throttle, but calls a new `api/eta.js#getTrafficEta(busId, stopPoint)` instead of loading the Google routes library.
- `remainingMetersAtRequest` is still captured on the phone, so `withTrafficEta` in `features/passenger/lib/busProgress.js` doesn't change.

## 3. No direct third-party calls from passenger browsers
- `lib/reverseGeocode.js`: remove the direct Nominatim fallback. It uses only `api/locations.js#reverseLocation`, the backend `LocationSearchService`, and otherwise returns the existing "Pinned (lat, lng)" placeholder.
- `computeOsrmRoute` in `lib/routeDirections.js` remains only for the mock studio, which is out of scope.

## 4. No Google route fallback for an opened bus
- `features/passenger/hooks/useSelectedBusRoute.js`: delete the Google Routes fallback.
- After step 1 every saved bus has a server-computed polyline. If one is still missing (old data), draw straight lines between the stops, as the owner page already does, and log a warning.
- `lib/loadGoogleMaps` stays: it's still needed for the map itself.

## 5. Server-side GPS sanity checks
- **New `service/bus/GpsSanityChecker`.** It keeps the last accepted fix per bus (lat, lng, time) and rejects a fix when:
  - its coordinates are out of range or outside the service area, or
  - the implied speed since the last accepted fix is above 150 km/h. Gaps over 5 minutes are allowed, for resuming after a tunnel or a restart.
- **`BusService.updateLocation`** calls it before anything else and answers `422 {"error": "...", "rejected": true, "active": true}`. The owner app ignores that reply and keeps sending. Its state is reset when sharing is switched on or off, and when the bus is deleted.

## Google keys (configuration, no code)
- **Server key** (`GOOGLE_MAPS_API_KEY` in `application-local.properties`): a separate key restricted to the Routes API and your server's IP. The current value is a placeholder, so until it's set, owner routes come from the OSRM fallback.
- Remove the fake `Referer` / `Origin` headers in `GoogleRoutesClient`. They only existed to make a browser key work on the server.
- **Browser key** (`VITE_GOOGLE_MAPS_API_KEY`): after this change it can be restricted to the Maps JavaScript API and your domain only.

## Critical files
**Backend**
- `service/bus/BusService.java`
- `controller/BusController.java`
- `client/GoogleRoutesClient.java`
- `service/transit/TransitGraphService.java`
- `dto/request/BusRegistrationRequest.java`
- `resources/application.properties`
- new: `service/route/RoadRouteService`, `service/bus/RouteStopsValidator`, `service/bus/GpsSanityChecker`, `controller/EtaController`, `security/RateLimiter`

**Frontend**
- `features/owner/components/OwnerDashboardPanel.jsx`
- `pages/OwnerDashboardPage.jsx`
- `features/passenger/hooks/useTrafficEta.js`
- `features/passenger/hooks/useSelectedBusRoute.js`
- `lib/reverseGeocode.js`
- `api/buses.js`
- new: `api/eta.js`

## Verification
- **Backend:** `./mvnw test`, with new JUnit tests for:
  - `RouteStopsValidator`: out-of-area, too many stops, long names;
  - `GpsSanityChecker`: a 300 km/h jump is rejected, a resume after 6 min is accepted;
  - `RoadRouteService`: falls back to OSRM when Google returns null.
- **Running backend:**
  - `curl /api/eta/traffic?busId=<live mock id>&stopLat=..&stopLng=..` returns `{minutes}`, or 204 without a key. A second call within 25 s is served from the cache, which shows in the log.
  - `curl -X POST /api/buses/route-preview` without a token returns 401.
- **Frontend:** `npm run build` passes and lint shows no new findings. `grep` confirms no `computeRoutes`, `routes.googleapis` or `nominatim.openstreetmap` calls remain outside the mock studio.
- **Manual (user, needs a Firebase login):**
  - register a bus: the route draws, and the database row has a server-made polyline and cells;
  - edit only the plate: no new routing call;
  - edit a stop: the route is recomputed;
  - an opened bus shows a traffic ETA ("· with traffic") when a server key is set;
  - share location and walk: positions update, and a spoofed jump is rejected.
