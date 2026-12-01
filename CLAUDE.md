# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

"Route Sync" bus tracking system. Bus owners register a bus + route and share live GPS; passengers search buses, track them live, and plan journeys (including transfers). Monorepo with two independent apps:

- `backend/` — Spring Boot 3.3 (Java 21, Maven wrapper), PostgreSQL, Firebase Admin, Uber H3 (Java)
- `frontend/` — React 19 + Vite 7, react-router, Leaflet/react-leaflet, Firebase client auth, Google Maps JS API, `h3-js`

## Commands

Backend (run from `backend/`; on Windows use `mvnw.cmd` or `./mvnw` from Git Bash):
- Run: `./mvnw spring-boot:run` (port 8080)
- Compile: `./mvnw compile`
- Tests: `./mvnw test`; single test: `./mvnw test -Dtest=ClassName#method`
  - The only test is the `@SpringBootTest` context-load test, which needs a reachable PostgreSQL and the Firebase key.

Frontend (run from `frontend/`):
- Dev server: `npm run dev` (proxies `/api` → `http://localhost:8080` and `/ws` → `ws://localhost:8080`; allows `.ngrok-free.dev` hosts for phone GPS testing)
- Build: `npm run build` · Lint: `npm run lint` (ESLint flat config) · No frontend tests.

## Local setup requirements

- PostgreSQL at `localhost:5432/bus_tracker_db` (configured in `backend/src/main/resources/application.properties`; `ddl-auto=update`, so schema evolves from entities).
- `backend/serviceAccountKey.json` (Firebase Admin credentials; gitignored). Loaded from classpath first, then the working directory.
- `google.maps.api-key` in `application.properties` (used by the backend's Google Routes client).
- `frontend/.env` / `.env.local`: `VITE_FIREBASE_*` and `VITE_GOOGLE_MAPS_API_KEY`.
- Google API quota matters here; prefer reusing stored polylines/H3 cells over making new Routes/Places calls.

## Architecture

### Auth
- Frontend signs in with Firebase and sends `Authorization: Bearer <idToken>`.
- `config/FirebaseAuthFilter` verifies the token **only for non-GET requests under `/api/buses`** and puts the UID in the `userUid` request attribute. All other endpoints, including `/api/dev/mock-buses`, `/api/journey`, and `/api/graph`, are unauthenticated.
- WebSocket `/ws/bus-tracker` uses `WebSocketAuthInterceptor`, which stores `ownerUid` in session attributes. `BusWebSocketHandler` can broadcast to everyone or only to one owner's sessions.

### Bus data: persisted vs in-memory
- `model/Bus` (JPA) holds the route definition: origin/destination as embedded `RouteLocation`, `waypoints` as an element collection, `travelDirection` (`FORWARD`/`REVERSE`), next-trip info, plus two cached TEXT columns: `routePolyline` (Google encoded polyline) and `h3Cells` (JSON array of H3 res-9 cell IDs). The frontend computes these (`lib/routeDirections.js` for the road route, `lib/h3Transit.js` for the H3 cells) and sends them when a bus is registered.
- `service/BusSimulationService` keeps **live state in memory only** (active buses, bus→owner map, `LiveLocation`s). A `@Scheduled` 2s tick pushes positions over the WebSocket. Owner GPS posts go to `POST /api/buses/{id}/location`. This class also carries `@EnableScheduling` for the whole app.

### Transit graph (journey planning)
- `service/graph/TransitGraphService` is an in-memory graph rebuilt from the DB on startup (`@PostConstruct`):
  - `nodes`: one `RouteNode` per bus route
  - `hexToRouteIndex`: an inverted index from H3 cell → (busId → stop index along the route)
  - `adjacencyList`: `TransferEdge`s between routes whose cells overlap or come close
- Any code that creates or edits a bus route must call `transitGraphService.addOrUpdateBusRoute(bus)` (or `removeBus`). `BusController` and `MockBusController` already do this. `addOrUpdateBusRoute` recomputes all edges.
- Endpoints:
  - `GET /api/journey/direct`: `findDirectRoutes`, single bus with no transfer
  - `GET /api/journey/plan`: `findJourneyPlans`, multi-leg `JourneyPlan`/`JourneyLeg` with a `sortBy` param
  - `GET /api/graph`, `POST /api/graph/rebuild`: graph dump and rebuild, used by the `/graph` dev page
- Direction matters: cell order follows the route, and `REVERSE` buses walk it backwards.

### Mock buses (dev/testing)
- These live in `service/mock/`.
- `MockBusSeeder` (CommandLineRunner) seeds routes. It tries Google Routes first and falls back to the public OSRM server.
- `MockBusSimulationWorker` moves mock buses along their decoded polylines every 2.5s.
- Both are controlled by `app.mock-buses.enabled` and `app.mock-buses.simulation-enabled`.
- `MockBusController` (`/api/dev/mock-buses`) is a CRUD/toggle/reverse/reseed API used by the frontend `/mock-buses` studio page.

### Frontend routes (`src/App.jsx`)
- `/`: passenger dashboard (`UserDashboardPage`), with tabs from `components/user/` for bus search, journey planner, and live tracking
- `/owner`: owner dashboard (registration, route editing, live GPS HUD), using `components/owner/`
- `/mock-buses`: Mock Bus Studio
- `/graph`: H3 transit graph visualizer
- `hooks/useWebSocket.js` connects to `/ws/bus-tracker` on `window.location.host`, so it works through the Vite proxy and through ngrok.
- Place search goes through the backend `/api/locations` (Nominatim). Google place pickers exist as alternatives.

## Notes

- `ToDo.txt` at the repo root holds the author's running list of open bugs and features (e.g., transfer-point quality, distance/time accuracy, auto-disabling tracking when a bus leaves its route).
