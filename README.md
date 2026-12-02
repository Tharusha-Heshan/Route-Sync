Route Sync - Bus Tracking System
A streamlined platform connecting bus owners with passengers for real time travel convenience.

Features
Bus Owners: Register your bus, set your route, and manage your vehicle status easily.
Passengers: Search for your destination and track buses on their journey in real time.

Tech Stack
Backend: Spring Boot
Frontend: React
Database: PostgreSQL
Authentication: Firebase

Repository layout
backend/   Spring Boot API (controller, service, repository, entity, dto, security, websocket, config)
frontend/  React + Vite app (api, components, features, pages, hooks, lib, styles)

Getting started
Backend (from backend/):
  1. Create a PostgreSQL database bus_tracker_db on localhost:5432.
  2. Copy src/main/resources/application-local.properties.example to application-local.properties
     and fill in your database password and Google Maps server key (this file is gitignored).
  3. Put the Firebase Admin key at backend/serviceAccountKey.json (gitignored).
  4. Run ./mvnw spring-boot:run (port 8080).
Frontend (from frontend/):
  1. Create frontend/.env.local with VITE_FIREBASE_* and VITE_GOOGLE_MAPS_API_KEY.
  2. npm install, then npm run dev. The dev server proxies /api and /ws to the backend.

Data
Expressway geometry (backend/src/main/resources/expressways.json) is from OpenStreetMap, © OpenStreetMap contributors, available under the ODbL. Refresh it with: node backend/scripts/fetch-expressways.mjs
