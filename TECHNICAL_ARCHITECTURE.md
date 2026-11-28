# Technical Architecture

## Overview

SmartNagar is an API-key-free civic complaint portal built from the existing React/Vite frontend and Express backend. The browser and backend communicate through same-origin `/api/...` routes. SQLite is the application database; classification, severity, and priority rules run locally.

## Main components

- `src/App.tsx` owns login state, role-based view selection, and complaint refreshes.
- `src/components/NagrikView.tsx` supports gallery/camera file inputs, local image-quality checks, local diagnosis, manual category/severity correction, Hindi drafts, weather-risk selection, and submission.
- `src/components/DepartmentView.tsx` lists department complaints and submits status, ETA, notes, and resolution-photo updates.
- `src/components/AdminView.tsx` provides admin user management and complaint records.
- `src/components/NagarNigamView.tsx` displays analytics, department summaries, and the hotspot map.
- `server.ts` hosts Express routes and either Vite middleware in development or `dist/` in production.
- `src/lib/complaintEngine.ts` performs deterministic Hindi/English/mixed-language category classification, severity assessment, and Hindi drafting.
- `src/lib/priorityEngine.ts` calculates priority and suggests likely duplicates.
- `ml/predict.py` is an optional local image inference process started by the backend. `ml/train.py` can train its four-class MobileNetV2 model.
- `db.ts` persists application records with `sql.js` (SQLite compiled to WebAssembly).

## Request and complaint flow

1. Login/register returns a user token and a separate diagnosis token.
2. A citizen selects a local photo. `src/lib/blurDetection.ts` estimates sharpness and brightness in the browser; it is a heuristic warning, not a classifier.
3. `POST /api/ai/diagnose` checks the image data, classifies the description with local rules, assesses severity, generates a Hindi draft, and invokes `ml/predict.py`.
4. If there is no trained image model, the response explicitly reports image prediction as unavailable. The UI requires a manual department choice/confirmation rather than inventing an image class.
5. On submission, `POST /api/complaints` validates the request, checks nearby unresolved complaints, calculates priority, allocates a tracking ID, and writes the complaint/history to SQLite.
6. Department status and resolution updates use `PATCH /api/complaints/:id/status`; resolving a complaint requires a resolution image.
7. Admin/municipal dashboards load records and analytics from the API and SQLite.

The diagnosis route retains legacy response field names such as `aiAnalysis`; `aiProvider: "local"` identifies the actual implementation. It does not call an AI provider.

## HTTP API

| Route | Purpose |
| --- | --- |
| `POST /api/auth/register`, `POST /api/auth/login` | Citizen registration and role login |
| `POST /api/ai/diagnose` | Local text/image diagnosis, severity, Hindi draft, and initial priority |
| `GET /api/complaints`, `POST /api/complaints` | Role-filtered complaint listing and citizen submission |
| `PATCH /api/complaints/:id/status` | Department/admin status and resolution updates |
| `GET /api/analytics/summary` | Municipal/admin summary analytics |
| `GET /api/admin/users`, `PATCH /api/admin/users/:id` | Admin user management |

Department and municipal complaint-list responses omit citizen identity fields. Admin endpoints intentionally have broader access in the current demo implementation.

## SQLite persistence

The default database is `data/nagarvani.sqlite`; `SQLITE_DB_PATH` can override it. The schema contains:

- `users`
- `departments`
- `complaints`
- `complaint_locations`
- `complaint_history`
- `resolution_updates`

Complaint payloads are stored as JSON alongside indexed/queryable fields. Writes are transactional, exported to a temporary file, and renamed into place. Demo users/departments/complaints are seeded only when absent, so ordinary restarts preserve existing records. This is a single-process/local-file design; use one server instance and a persistent disk if deploying to a filesystem that can be ephemeral. Existing data from an old MongoDB setup is not migrated automatically.

## Priority and duplicate rules

Severity points are Low 10, Medium 25, High 45, and Critical 65. Weather contributes 0/10/20/30 points for Normal/Light Rain/Heavy Rain/Flood, multiplied by category (roads/drainage 1.0, electricity 0.8, sanitation 0.6). Similar open complaints add 10 each up to 20; pending time adds 5 per full day up to 20; public-safety signals add 20. Scores map to Critical at 85+, High at 60+, Medium at 35+, otherwise Low.

Duplicate suggestions require the same category, a location within 500 metres, and description-token Jaccard similarity of at least 0.3 with at least two shared tokens. Suggestions do not merge records.

Weather risk is selected by the citizen or explicitly labelled simulated for seeded data; it is not a live forecast.

## External connectivity and offline limits

No Gemini/OpenAI/Claude inference or paid weather service is configured. Runtime complaint rules, SQLite, and local image inference do not require a cloud AI service.

The full UI is **not verified as fully offline**. Current external network dependencies include:

- Leaflet CSS from `unpkg.com` in `index.html`.
- OpenStreetMap tile images in `src/components/HotspotMap.tsx`.
- Unsplash sample/demo photos in `server.ts` and `src/components/NagrikView.tsx`.
- The default image-training option (`--weights imagenet`) can download public ImageNet MobileNetV2 weights. Use `--weights none` to avoid that training-time download.

Normal citizen-uploaded photos, local diagnosis, and API routes are processed locally after dependencies are installed. Map tiles and remote sample photos will not load without network access.

## Important deployment limitation

Authentication is currently demonstration-grade: passwords are stored as plain text, bearer tokens are user IDs, and admin user APIs return password values. Do not process real identities or citizen data with this build. A production deployment requires proper password hashing, signed expiring sessions, and password-free admin APIs. Rate limits and diagnosis sessions are also in-process memory and are not shared across instances.
