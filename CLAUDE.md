# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

"RouteSync" bus tracking system. Bus owners register a bus + route and share live GPS; passengers search buses, track them live, and plan journeys (including transfers). Monorepo with two independent apps:

- `backend/` — Spring Boot 3.3 (Java 21, Maven wrapper), PostgreSQL, Firebase Admin, Uber H3 (Java)
- `frontend/` — React 19 + Vite 7, react-router, Firebase client auth, Google Maps JS API, `h3-js`

## Commands

Backend (run from `backend/`; on Windows use `mvnw.cmd` or `./mvnw` from Git Bash):
- Run: `./mvnw spring-boot:run` (port 8080)
- Compile: `./mvnw compile`
- Tests: `./mvnw test`; single test: `./mvnw test -Dtest=ClassName#method`
  - Tests: the `@SpringBootTest` context-load test (needs a reachable PostgreSQL and the Firebase key) and `ExpresswayIndexTest`.

Frontend (run from `frontend/`):
- Dev server: `npm run dev` (proxies `/api` → `http://localhost:8080` and `/ws` → `ws://localhost:8080`; allows `.ngrok-free.dev` hosts for phone GPS testing)
- Build: `npm run build` · Lint: `npm run lint` (ESLint flat config) · No frontend tests.

## Local setup requirements

- PostgreSQL at `localhost:5432/bus_tracker_db` (`ddl-auto=update`, so schema evolves from entities).
- Secrets are not in `application.properties`, which only holds `${DB_URL}`, `${DB_USERNAME}`, `${DB_PASSWORD}` and `${GOOGLE_MAPS_API_KEY}` placeholders. Real values go in the gitignored `backend/src/main/resources/application-local.properties` (imported via `spring.config.import`; template: `application-local.properties.example`) or in environment variables.
- `backend/serviceAccountKey.json` (Firebase Admin credentials; gitignored). Loaded from classpath first, then the working directory, so run the backend from `backend/`.
- `frontend/.env` / `.env.local`: `VITE_FIREBASE_*` and `VITE_GOOGLE_MAPS_API_KEY`.
- Google API quota matters here; prefer reusing stored polylines/H3 cells over making new Routes/Places calls.

## Architecture

### Auth
- Frontend signs in with Firebase and sends `Authorization: Bearer <idToken>`.
- `security/FirebaseAuthFilter` verifies the token **only for non-GET requests under `/api/buses`** and puts the UID in the `userUid` request attribute. All other endpoints, including `/api/dev/mock-buses`, `/api/journey`, and `/api/graph`, are unauthenticated.
- Owner endpoints in `controller/BusController` check the token and bus ownership through `security/OwnerAuthService` (401 missing, 403 invalid or not yours, 404 unknown bus). Errors are thrown as `exception/ApiException` and returned as `{"error": ...}` by `ApiExceptionHandler`.
- WebSocket `/ws/bus-tracker` uses `security/WebSocketAuthInterceptor`, which stores `ownerUid` in session attributes. `websocket/BusWebSocketHandler` can broadcast to everyone or only to one owner's sessions.

### Backend layout (`com.bustracker.backend`)
- `controller/` (HTTP only; `controller/dev/` for the mock bus API), `service/` (logic), `repository/`, `entity/` (JPA), `dto/request` + `dto/response`, `security/`, `exception/`, `websocket/`, `config/`, `client/` (outbound Google Routes / OSRM), `util/PolylineDecoder`.
- `service/bus/BusService` holds the owner bus lifecycle (register, edit route, sharing, direction, next trip, GPS + off-route check via `RouteDeviationMonitor`, delete) and passenger search.

### Bus data: persisted vs in-memory
- `entity/Bus` (JPA) holds the route definition: origin/destination as embedded `RouteLocation`, `waypoints` as an element collection, `travelDirection` (`FORWARD`/`REVERSE`), next-trip info, plus two cached TEXT columns: `routePolyline` (Google encoded polyline) and `h3Cells` (JSON array of H3 res-9 cell IDs). The **server** computes both from the stops (`service/route/RoadRouteService`: Google Routes with the server key, then OSRM; cells via `TransitGraphService.computeH3Cells`) when a bus is registered or its stops change. Clients send only the stops, which `RouteStopsValidator` checks (service area from `app.service-area.*`, sizes). The owner's "Draw road path" uses `POST /api/buses/route-preview`.
- Owner GPS fixes pass `GpsSanityChecker` (inside the service area, no jumps above 150 km/h) before the off-route check.
- Traffic-aware ETAs come from `GET /api/eta/traffic` (`TrafficEtaService`, server key, bus position from live tracking, shared 25 s per bus and stop area). Browsers never call Google Routes, Nominatim or OSRM directly (only the dev mock studio still does).
- `google.maps.api-key` must be a **server** key (Routes API, IP-restricted); the browser key (`VITE_GOOGLE_MAPS_API_KEY`) only needs the Maps JavaScript API.
- `service/bus/BusSimulationService` keeps **live state in memory only** (active buses, bus→owner map, `LiveLocation`s). A `@Scheduled` 2s tick pushes positions over the WebSocket. Owner GPS posts go to `POST /api/buses/{id}/location`. `@EnableScheduling` lives in `config/SchedulingConfig`.

### Transit graph (journey planning)
- `service/transit/TransitGraphService` is an in-memory graph rebuilt from the DB on startup (`@PostConstruct`):
  - `nodes`: one `RouteNode` per bus route
  - `hexToRouteIndex`: an inverted index from H3 cell → (busId → stop index along the route)
  - `adjacencyList`: `TransferEdge`s between routes whose cells overlap or come close
- The planners only read the graph (through `nodesView()` and public helpers): `DirectRouteService` and `JourneyPlannerService`. Stateless distance/polyline helpers are in `RouteGeometry`.
- Any code that creates or edits a bus route must call `transitGraphService.addOrUpdateBusRoute(bus)` (or `removeBus`). `BusService` and `MockBusController` already do this. `addOrUpdateBusRoute` recomputes all edges.
- Endpoints:
  - `GET /api/journey/direct`: `DirectRouteService.findDirectRoutes`, single bus with no transfer
  - `GET /api/journey/plan`: `JourneyPlannerService.findJourneyPlans`, multi-leg `JourneyPlan`/`JourneyLeg` (in `dto/response`) with a `sortBy` param. Each option carries all bus-level variants in `alternatives`; the frontend picks the reachable one.
  - `GET /api/graph`, `POST /api/graph/rebuild`: graph dump and rebuild, used by the `/graph` dev page
- Direction matters: cell order follows the route, and `REVERSE` buses walk it backwards.

### Mock buses (dev/testing)
- `service/mock/` holds the seeder and the simulation worker; the API is `controller/dev/MockBusController`.
- `MockBusSeeder` (CommandLineRunner) seeds routes. It tries Google Routes first and falls back to the public OSRM server.
- `MockBusSimulationWorker` moves mock buses along their decoded polylines every 2.5s.
- Both are controlled by `app.mock-buses.enabled` and `app.mock-buses.simulation-enabled`.
- `MockBusController` (`/api/dev/mock-buses`) is a CRUD/toggle/reverse/reseed API used by the frontend `/mock-buses` studio page.

### Frontend layout (`frontend/src`)
- Imports use the `@/` alias for `src/` (`vite.config.js` + `jsconfig.json`).
- `api/`: every backend call (`apiFetch` adds the JSON body and the Firebase bearer token; calls return the raw `Response`).
- `components/` (shared UI: `layout/AppTopbar`, `map/BusMap`, `places/` pickers, `auth/FirebaseAuth`), `features/` (feature code), `pages/`, `hooks/` (shared hooks), `lib/` (shared helpers), `styles/index.css` (design tokens and `ui-*` classes).
- `components/places/GooglePlacePicker` and `GoogleTransitStopPicker` are unused on purpose (paused to save Google quota). Keep them.

### Frontend routes (`src/app/App.jsx`)
- `/`: passenger dashboard (`pages/PassengerDashboardPage`). The page keeps state shared by both tabs; each tab's state is in `features/passenger/hooks/` (`useBusSearch`, `useJourneyPlanner`, `usePassengerLocation`, `useOpenedBusProgress`, `useSelectedBusRoute`). Timing and ranking logic is in `features/passenger/lib/` (`busProgress`, `journeyTiming`, `journeyMapRoute`).
- `/owner`: owner dashboard (registration, route editing with pin-on-map, live GPS HUD), using `features/owner/components/`
- `/mock-buses`: Mock Bus Studio (`features/dev-tools/mock-studio/`)
- `/graph`: H3 transit graph visualizer
- `hooks/useWebSocket.js` connects to `/ws/bus-tracker` on `window.location.host`, so it works through the Vite proxy and through ngrok.
- Place search goes through the backend `/api/locations` (Nominatim). Google place pickers exist as alternatives.

## Notes

- `ToDo.txt` at the repo root holds the author's running list of open bugs and features (e.g., transfer-point quality, distance/time accuracy, auto-disabling tracking when a bus leaves its route).
