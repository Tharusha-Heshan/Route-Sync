# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

"RouteSync" bus tracking system. Bus owners register a bus + route and share live GPS; passengers search buses, track them live, and plan journeys (including transfers). Monorepo with two independent apps:

- `backend/` — Spring Boot 3.3 (Java 21, Maven wrapper), PostgreSQL, Redis, Firebase Admin, Uber H3 (Java)
- `frontend/` — React 19 + Vite 7, react-router, Firebase client auth, Google Maps JS API, `h3-js`

## Commands

Backend (run from `backend/`; on Windows use `mvnw.cmd` or `./mvnw` from Git Bash):
- Run: `./mvnw spring-boot:run` (port 8080)
- Compile: `./mvnw compile`
- Tests: `./mvnw test`; single test: `./mvnw test -Dtest=ClassName#method`
  - Tests: the `@SpringBootTest` context-load test (needs reachable PostgreSQL and Redis and the Firebase key) plus unit tests (`ExpresswayIndexTest`, `GpsSanityCheckerTest` with a mocked Redis, etc.).

Frontend (run from `frontend/`):
- Dev server: `npm run dev` (proxies `/api` → `http://localhost:8080` and `/ws` → `ws://localhost:8080`; allows `.ngrok-free.dev` hosts for phone GPS testing)
- Build: `npm run build` · Lint: `npm run lint` (ESLint flat config) · No frontend tests.

## Local setup requirements

- PostgreSQL at `localhost:5432/bus_tracker_db` (`ddl-auto=update`, so schema evolves from entities).
- Redis at `localhost:6379` (`REDIS_HOST`/`REDIS_PORT`/`REDIS_PASSWORD`). Start it with `docker compose up -d redis` from the repo root (`docker-compose.yml`). The backend needs it for live tracking.
- Secrets are not in `application.properties`, which only holds `${DB_URL}`, `${DB_USERNAME}`, `${DB_PASSWORD}`, `${GOOGLE_MAPS_API_KEY}` and `${REDIS_*}` placeholders. Real values go in the gitignored `backend/src/main/resources/application-local.properties` (imported via `spring.config.import`; template: `application-local.properties.example`) or in environment variables.
- `backend/serviceAccountKey.json` (Firebase Admin credentials; gitignored). `FirebaseConfig` reads `FIREBASE_CREDENTIALS_JSON` (the JSON itself), then `FIREBASE_CREDENTIALS_PATH`, then the classpath, then the working directory, so run the backend from `backend/` locally.
- `frontend/.env` / `.env.local`: `VITE_FIREBASE_*` and `VITE_GOOGLE_MAPS_API_KEY`.
- Google API quota matters here; prefer reusing stored polylines/H3 cells over making new Routes/Places calls.

## Deployment

- One Docker image (root `Dockerfile`) holds everything: it builds the React app (`VITE_*` passed as build args), copies `dist` into the Spring Boot jar's `static/`, and runs the jar as user 1000 with the JVM capped for 512 MB. `config/SpaForwardController` serves `index.html` for `/owner`.
- Hosted on Azure App Service: app `routesynclk` (https://routesynclk.azurewebsites.net), resource group `routesync-rg`, Linux plan `B1Plan` (Basic B1). It runs the Docker Hub image `tharushaheshan/routesync:latest`, with Supabase (PostgreSQL, session pooler) and Redis Cloud (free). Runtime settings are app settings (environment variables): `DB_*`, `DB_POOL_SIZE`, `REDIS_*`, `GOOGLE_MAPS_API_KEY`, `FIREBASE_CREDENTIALS_JSON`, plus `WEBSITES_PORT=8080`; Web sockets and Always On are enabled.
- The app was created with `az webapp create` (no `--domain-name-scope`) to get the plain `routesynclk.azurewebsites.net` hostname; the Azure portal always adds a random "secure unique default hostname" suffix now. A new hostname must be added to Firebase Authentication's authorized domains and to the browser Maps key's allowed websites.
- Redeploy: build the image with the `VITE_*` build args, push it to Docker Hub, then restart the app (`az webapp restart -g routesync-rg -n routesynclk`) or let the Docker Hub webhook (Azure continuous deployment) pull it.
- `scripts/deploy-huggingface.sh` is from the earlier Hugging Face Space deployment and is no longer used. Never commit binaries (`frontend/ngrok.exe` is gitignored).

## Architecture

### Auth
- Frontend signs in with Firebase and sends `Authorization: Bearer <idToken>`.
- `security/FirebaseAuthFilter` verifies the token **only for non-GET requests under `/api/buses`** and puts the UID in the `userUid` request attribute. All other endpoints, including `/api/journey`, are unauthenticated.
- Owner endpoints in `controller/BusController` check the token and bus ownership through `security/OwnerAuthService` (401 missing, 403 invalid or not yours, 404 unknown bus). Errors are thrown as `exception/ApiException` and returned as `{"error": ...}` by `ApiExceptionHandler`.
- WebSocket `/ws/bus-tracker` uses `security/WebSocketAuthInterceptor`, which stores `ownerUid` in session attributes. `websocket/BusWebSocketHandler` can broadcast to everyone or only to one owner's sessions.

### Backend layout (`com.bustracker.backend`)
- `controller/` (HTTP only), `service/` (logic), `repository/`, `entity/` (JPA), `dto/request` + `dto/response`, `security/`, `exception/`, `websocket/`, `config/`, `cluster/` (Redis locks and cross-instance events), `client/` (outbound Google Routes / OSRM), `util/PolylineDecoder`.
- `service/bus/BusService` holds the owner bus lifecycle (register, edit route, sharing, direction, next trip, GPS + off-route check via `RouteDeviationMonitor`, delete) and passenger search.
- Find a bus finds a specific bus, unlike the journey planner: only a bus's own trip start and end cities can be picked. `GET /api/buses/trip-ends` gives `[start, end]` of each live or scheduled bus's trip (current direction when live, next-trip direction when scheduled); `GET /api/buses/search` returns buses whose trip starts at From and ends at To. `useBusSearch.tripCities` narrows each picker to cities forming a real pair with the other one.

### Bus data: persisted vs live
- `entity/Bus` (JPA) holds the route definition: origin/destination as embedded `RouteLocation`, `waypoints` as an element collection, `travelDirection` (`FORWARD`/`REVERSE`), next-trip info, plus two cached TEXT columns: `routePolyline` (Google encoded polyline) and `h3Cells` (JSON array of H3 res-9 cell IDs). The **server** computes both from the stops (`service/route/RoadRouteService`: Google Routes with the server key, then OSRM; cells via `TransitGraphService.computeH3Cells`) when a bus is registered or its stops change. Clients send only the stops, which `RouteStopsValidator` checks (service area from `app.service-area.*`, sizes).
- Owner GPS fixes pass `GpsSanityChecker` (inside the service area, no jumps above 150 km/h) before the off-route check.
- Traffic-aware ETAs come from `GET /api/eta/traffic` (`TrafficEtaService`, server key, bus position from live tracking, shared 25 s per bus and stop area; off unless `app.traffic-eta.enabled=true`, which needs a Google key with billing, so passengers see distance-based ETAs). Browsers never call Google Routes, Nominatim or OSRM directly.
- `google.maps.api-key` must be a **server** key (Routes API, IP-restricted); the browser key (`VITE_GOOGLE_MAPS_API_KEY`) only needs the Maps JavaScript API.
- `service/bus/BusSimulationService` keeps **live state in Redis** (not PostgreSQL): `live:buses` (busId → JSON snapshot incl. owner UID), `live:locations` (busId → `lat,lng,speed,heading`), `live:version` (bumped on snapshot changes so instances re-read only then). Each instance's `@Scheduled` 2s tick pushes that shared state to its own WebSocket clients. Owner GPS posts go to `POST /api/buses/{id}/location`. `@EnableScheduling` lives in `config/SchedulingConfig`.

### Running several backend instances (Redis)
- Every instance is stateless towards clients, so any request or WebSocket can land on any instance behind a load balancer (no sticky sessions needed; the balancer must allow WebSocket upgrades).
- Shared in Redis: live state (above), `RateLimiter` counters, `TrafficEtaService` cache, `GpsSanityChecker` last fix, `RouteDeviationMonitor` armed/off-route state, the Nominatim search cache (pin names are not cached).
- `cluster/ClusterLock`: Redis locks per instance id. `MockBusSeeder` seeds only on the instance holding `mock-seed:lock`; `MockBusSimulationWorker` drives demo buses only on the holder of `mock-sim:leader` (renewed every tick, 10 s TTL; another instance takes over and resumes from the live positions).
- `cluster/ClusterEvents` + `TransitGraphSyncListener`: `TransitGraphService.addOrUpdateBusRoute`/`removeBus` publish on Redis pub/sub (after commit); other instances reload that bus from the DB via `addOrUpdateBusRouteLocally`/`removeBusLocally`.
- Behind a proxy, `request.getRemoteAddr()` (used for per-IP rate limits) is the proxy's address until forwarded headers are configured.

### Transit graph (journey planning)
- `service/transit/TransitGraphService` is an in-memory graph rebuilt from the DB on startup (`@PostConstruct`):
  - `nodes`: one `RouteNode` per bus route
  - `hexToRouteIndex`: an inverted index from H3 cell → (busId → stop index along the route)
  - `adjacencyList`: `TransferEdge`s between routes whose cells overlap or come close
- The planners only read the graph (through `nodesView()` and public helpers): `DirectRouteService` and `JourneyPlannerService`. Stateless distance/polyline helpers are in `RouteGeometry`.
- Any code that creates or edits a bus route must call `transitGraphService.addOrUpdateBusRoute(bus)` (or `removeBus`). `BusService`, `MockBusSeeder` and `MockBusSimulationWorker` already do this. `addOrUpdateBusRoute` recomputes all edges.
- Endpoints:
  - `GET /api/journey/direct`: `DirectRouteService.findDirectRoutes`, single bus with no transfer
  - `GET /api/journey/plan`: `JourneyPlannerService.findJourneyPlans`, multi-leg `JourneyPlan`/`JourneyLeg` (in `dto/response`) with a `sortBy` param. Each option carries all bus-level variants in `alternatives`; the frontend picks the reachable one.
- Direction matters: cell order follows the route, and `REVERSE` buses walk it backwards.

### Demo buses
- There are no dev tools in the app (the Mock Bus Studio, the `/graph` page and the passenger map's developer dock were removed before deployment). Demo buses keep a fresh deployment populated instead.
- `service/mock/MockBusSeeder` (CommandLineRunner) seeds 20 buses on 14 inter-city routes from `backend/src/main/resources/demo-routes.json` (stops in FORWARD order, bus ids must start with `MOCK-BUS-`, plates `DEMO-...`). It deletes `MOCK-BUS-*` buses that are no longer in the file. Road paths come from `RoadRouteService` (Google, then OSRM, then straight lines) once per route and are reused while the stops are unchanged. To change the demo buses, edit the JSON and restart.
- `MockBusSimulationWorker` starts on `ApplicationReadyEvent` (after seeding) and moves each bus a distance per 2.5 s tick from its speed (35–55 km/h, 65–85 km/h on `EX*` routes). At each end of the route it waits 5 minutes at 0 km/h, then turns around: it saves the new direction, swaps the live copy (`BusSimulationService.refreshLiveBus`) and updates the transit graph.
- Both are controlled by `app.mock-buses.enabled` and `app.mock-buses.simulation-enabled`.

### Frontend layout (`frontend/src`)
- Imports use the `@/` alias for `src/` (`vite.config.js` + `jsconfig.json`).
- `api/`: every backend call (`apiFetch` adds the JSON body and the Firebase bearer token; calls return the raw `Response`).
- `components/` (shared UI: `layout/AppTopbar`, `map/BusMap`, `places/` pickers, `auth/FirebaseAuth`), `features/` (feature code), `pages/`, `hooks/` (shared hooks), `lib/` (shared helpers), `styles/index.css` (design tokens and `ui-*` classes).
- Demo buses (`MOCK-BUS-*`, `mock: true` in REST and WebSocket data) must stay labelled wherever a bus appears, so visitors don't take them for real registered buses: `lib/demoBus.isDemoBus`, `components/bus/DemoBusTag`, the dismissible `DemoBusesNotice` on the passenger panel, and the map marker title and info window.
- No H3 hexagons are drawn anywhere in the UI (`h3-js` was removed); H3 is backend-only, for journey planning.
- Owner route editing redraws the road path automatically (debounced, cached per stops) through `POST /api/buses/route-preview`; there is no "Draw road path" button.
- `components/places/GooglePlacePicker` and `GoogleTransitStopPicker` are unused on purpose (paused to save Google quota). Keep them.

### Frontend routes (`src/app/App.jsx`)
- `/`: passenger dashboard (`pages/PassengerDashboardPage`). The page keeps state shared by both tabs; each tab's state is in `features/passenger/hooks/` (`useBusSearch`, `useJourneyPlanner`, `usePassengerLocation`, `useOpenedBusProgress`, `useSelectedBusRoute`). Timing and ranking logic is in `features/passenger/lib/` (`busProgress`, `journeyTiming`, `journeyMapRoute`).
- `/owner`: owner dashboard (registration, route editing with pin-on-map, live GPS HUD), using `features/owner/components/`
- `hooks/useWebSocket.js` connects to `/ws/bus-tracker` on `window.location.host`, so it works through the Vite proxy and through ngrok.
- Place search goes through the backend `/api/locations` (Nominatim, cached in Redis and rate-limited per IP; `components/places/NominatimPlacePicker`). Google Places was tried and dropped: the Google project has no billing. Google place pickers exist as alternatives.

## Notes

- `ToDo.txt` at the repo root holds the author's running list of open bugs and features (e.g., transfer-point quality, distance/time accuracy, auto-disabling tracking when a bus leaves its route).
