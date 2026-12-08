# RouteSync

**Live bus tracking and journey planning for Sri Lanka.** Bus owners share their bus's GPS from a phone; passengers see where their bus is, when it reaches their stop, and how to get anywhere, transfers included.

🔗 **Live demo:** [routesynclk.azurewebsites.net](https://routesynclk.azurewebsites.net)

> The demo runs simulated buses on 14 inter-city routes so there is always something to track. They are labelled **Demo** everywhere they appear.

---

## Features

### For passengers
- **Find a bus**: pick where your bus starts and ends, see every live or scheduled bus on that trip, and open one to follow it on the map.
- **Arrival at your stop**: set your stop (search, current location or a pin on the map) to see how far away the bus is and when it arrives. Buses that have already passed stay on the map in grey.
- **Plan a journey**: choose any start and end point and get bus options, including trips with a transfer and short walks, ranked by what you can still catch.
- **Live updates**: positions stream over WebSocket every couple of seconds; no refreshing needed.

### For bus owners
- **Register a bus** with its route: start, end and stops, searched or pinned on the map. The road path is drawn automatically.
- **Share live GPS** from the phone browser, with a heads-up display of speed and position.
- **Manage trips**: switch direction, schedule the next departure, edit the route, or stop sharing.
- Off-route detection and GPS sanity checks keep bad fixes off the passenger map.

---

## How it works

```
 Owner's phone ──GPS──▶  Spring Boot API  ──WebSocket──▶  Passengers' browsers
                          │        │
                PostgreSQL│        │Redis
          (buses, routes, │        │(live positions, rate limits,
           road paths,    │        │ caches, cross-instance events)
           H3 cells)      ▼        ▼
```

- **Routes** are stored once with their road path (Google Routes, falling back to OSRM) and the [H3](https://h3geo.org/) cells they cover, so passengers never trigger new map API calls.
- **Journey planning** uses an in-memory transit graph: an index from H3 cell to the buses passing through it, plus transfer edges where routes meet. Direction matters: a bus heading the other way is not an option.
- **Live state** lives in Redis, so several backend instances can run behind a load balancer and share it.

---

## Tech stack

| Layer | Technology |
|---|---|
| Frontend | React 19, Vite 7, React Router, Google Maps JavaScript API |
| Backend | Spring Boot 3.3, Java 21, WebSocket, Uber H3 |
| Data | PostgreSQL (Supabase in production), Redis (Redis Cloud in production) |
| Auth | Firebase Authentication (client) + Firebase Admin (server token checks) |
| Place search | OpenStreetMap Nominatim, through the backend with caching |
| Hosting | One Docker image on Azure App Service |

---

## Running locally

### Prerequisites
- Java 21, Node.js 22, Docker (for Redis)
- PostgreSQL with a database named `bus_tracker_db` on `localhost:5432`
- A Firebase project (Authentication enabled) and a Google Maps API key

### 1. Start Redis
```bash
docker compose up -d redis
```

### 2. Backend (from `backend/`)
1. Copy `src/main/resources/application-local.properties.example` to `application-local.properties` and fill in your database password and Google Maps **server** key. This file is gitignored.
2. Put your Firebase Admin key at `backend/serviceAccountKey.json` (gitignored).
3. Run it:
   ```bash
   ./mvnw spring-boot:run        # Windows: mvnw.cmd spring-boot:run
   ```
   The API starts on port 8080. The tables are created automatically, and demo buses are seeded on first start.

### 3. Frontend (from `frontend/`)
1. Create `frontend/.env.local`:
   ```env
   VITE_FIREBASE_API_KEY=...
   VITE_FIREBASE_AUTH_DOMAIN=...
   VITE_FIREBASE_PROJECT_ID=...
   VITE_FIREBASE_STORAGE_BUCKET=...
   VITE_FIREBASE_MESSAGING_SENDER_ID=...
   VITE_FIREBASE_APP_ID=...
   VITE_GOOGLE_MAPS_API_KEY=...
   ```
2. Install and run:
   ```bash
   npm install
   npm run dev
   ```
   Open http://localhost:5173. The dev server forwards `/api` and `/ws` to the backend.

### Useful commands
| Command | Where | What it does |
|---|---|---|
| `./mvnw test` | `backend/` | Runs the backend tests (the context test needs PostgreSQL, Redis and the Firebase key) |
| `npm run lint` | `frontend/` | Lints the frontend |
| `npm run build` | `frontend/` | Builds the frontend for production |

---

## Configuration

The backend reads these from environment variables (or `application-local.properties` locally):

| Variable | Purpose |
|---|---|
| `DB_URL`, `DB_USERNAME`, `DB_PASSWORD` | PostgreSQL connection |
| `REDIS_HOST`, `REDIS_PORT`, `REDIS_PASSWORD` | Redis connection |
| `GOOGLE_MAPS_API_KEY` | Server key for Google Routes (road paths) |
| `FIREBASE_CREDENTIALS_JSON` | Firebase Admin key as JSON (or `FIREBASE_CREDENTIALS_PATH`, or `serviceAccountKey.json`) |

Feature switches in `application.properties`:

| Setting | Default | Effect |
|---|---|---|
| `app.mock-buses.enabled` | `true` | Seed demo buses from `demo-routes.json` |
| `app.mock-buses.simulation-enabled` | `true` | Move the demo buses along their routes |
| `app.traffic-eta.enabled` | `false` | Traffic-aware arrival times (needs a Google key with billing) |
| `app.service-area.*` | Sri Lanka | Bounding box for valid stops and GPS fixes |

---

## Deployment

The root `Dockerfile` builds everything into one image: it builds the React app, places it inside the Spring Boot jar, and runs it on port 8080 with the JVM tuned for small (512 MB) instances.

```bash
docker build -t <dockerhub-user>/routesync:latest \
  --build-arg VITE_FIREBASE_API_KEY=... \
  --build-arg VITE_FIREBASE_AUTH_DOMAIN=... \
  --build-arg VITE_FIREBASE_PROJECT_ID=... \
  --build-arg VITE_FIREBASE_STORAGE_BUCKET=... \
  --build-arg VITE_FIREBASE_MESSAGING_SENDER_ID=... \
  --build-arg VITE_FIREBASE_APP_ID=... \
  --build-arg VITE_GOOGLE_MAPS_API_KEY=... \
  .
docker push <dockerhub-user>/routesync:latest
```

On the host, set the variables from [Configuration](#configuration) plus `WEBSITES_PORT=8080` (Azure), and enable WebSockets. Remember to add the site's domain to Firebase's authorized domains and to the browser Maps key's allowed websites.

---

## Project layout

```
backend/    Spring Boot API
  controller/  HTTP endpoints        service/   business logic (bus, route, transit, mock)
  entity/      JPA entities          security/  Firebase auth, ownership checks
  websocket/   live updates          cluster/   Redis locks and cross-instance events
frontend/   React app
  api/         backend calls         features/  passenger and owner feature code
  components/  shared UI (map, ...)  pages/     page components
Dockerfile  single-image build for deployment
```

---

## Data and credits

- Expressway geometry (`backend/src/main/resources/expressways.json`) is from [OpenStreetMap](https://www.openstreetmap.org/copyright), © OpenStreetMap contributors, available under the ODbL. Refresh it with `node backend/scripts/fetch-expressways.mjs`.
- Place search uses [Nominatim](https://nominatim.org/) (OpenStreetMap data).
- Road routing falls back to [OSRM](https://project-osrm.org/) when Google Routes is unavailable.
