# SmartNagar

SmartNagar is a Hindi/English civic-complaint portal for citizens and municipal teams. Citizens can submit a complaint with a photo and location, get a rule-based category/severity suggestion and Hindi draft, and track progress. Department, municipal, and admin dashboards support complaint triage, hotspot mapping, and locally selected weather-risk prioritization.

## Technology and architecture

- React 19, TypeScript, Vite, Tailwind CSS, and Leaflet power the role-based SPA.
- Express 4 serves the API and the Vite SPA in development, and the built frontend in production.
- Complaint registration, authentication, department status updates, analytics, diagnosis, and priority scoring are implemented in `server.ts`.
- SQLite persists users, departments, complaints, locations, complaint history, and resolution updates in `data/nagarvani.sqlite`. `sql.js` runs SQLite through WebAssembly, so a native C++ build toolchain is not required.
- Priority scoring uses rule-based severity, manually selected or explicitly simulated weather risk, similar unresolved complaints, pending duration, and public-safety signals. The app does not fetch live weather.
- Image uploads are validated and checked for blur in the browser. The diagnosis uses the citizen's description and keyword rules, and runs the bundled MobileNetV2 model locally. If model dependencies are unavailable or confidence is low, citizens are prompted to choose the department manually.

Demo accounts and complaints are seeded in `server.ts`. Authentication is demo-only: passwords are stored as plain text, bearer tokens are user IDs, and admin user APIs return password values. Do not use this build with real users or citizen data until password hashing, signed expiring sessions, and password-free admin APIs are implemented.

## Run locally

Requirements: Node.js 24 and npm. For image classification locally, also install Python and the image requirements:

```powershell
npm install
if (-not (Test-Path .env.local)) { Copy-Item .env.example .env.local }
# Set the DEMO_*_PASSWORD values in .env.local.
npm run dev
```

```powershell
python -m pip install -r ml/image-requirements.txt
```

The app is served at `http://localhost:3000`. SQLite is stored at `data/nagarvani.sqlite` by default; override this with `SQLITE_DB_PATH`. Keep `.env.local` private and never commit real passwords. The server loads `.env.local` and `.env`.

Useful commands:

```powershell
npm run lint
npm run build
npm start
```

## API overview

| Endpoint | Purpose | Access |
| --- | --- | --- |
| `POST /api/auth/register` | Register a citizen and issue login and diagnosis credentials. | Public |
| `POST /api/auth/login` | Sign in and issue login and diagnosis credentials. | Public |
| `POST /api/ai/diagnose` | Validate a photo, run local image and description classification when available, draft a Hindi complaint, and calculate priority from the selected local weather risk. | Login-issued diagnosis token; 10 requests/account and IP/15 minutes |
| `GET /api/complaints` | List complaints permitted for the signed-in role. | Signed in |
| `POST /api/complaints` | Submit a complaint. | Citizen |
| `PATCH /api/complaints/:id/status` | Update complaint status and attach resolution evidence. | Signed in; role and department checks apply |
| `GET /api/analytics/summary` | View municipal complaint analytics. | Municipal or admin role |

`POST /api/ai/diagnose` keeps the existing diagnosis response fields and accepts `imageBase64`, optional `userNotes`, and `weatherRisk` (`normal`, `light_rain`, `heavy_rain`, or `flood`). Its `aiAnalysis`, `aiProvider`, `weather`, and `priority` response fields remain available. It also returns `imagePrediction` with `status`, `category`, `candidateCategory`, `confidence`, and `reasonCode`. A missing model or a low-confidence result has no confirmed category. The `aiProvider` value is `local`. No external AI provider or AI API key is required.

JSON request bodies are limited to 6 MB. Uploaded diagnosis and complaint photos must be JPEG, PNG, or WebP and no larger than 4 MB. Diagnosis sessions expire after 24 hours. The diagnosis rate limit and session store are in-process memory; use a shared store and edge-level limits for multi-instance production deployments.

## Local complaint and image classifiers

Citizens can choose Normal, Light Rain, Heavy Rain, or Flood Risk. The selection is labeled as manual; seeded demo records are labeled simulated. Neither is represented as live weather. Similar nearby complaints require the same category and similar descriptions; matches are suggestions only and are never merged automatically.

The Node.js diagnosis endpoint uses `src/lib/complaintEngine.ts` for Hindi, English, and mixed-language descriptions, severity rules, and Hindi complaint templates. Citizens can review and correct the suggested category and severity.

The separate text-classification experiment in `ml/train_classifier.py` uses a small synthetic TF-IDF/Logistic Regression dataset; its metrics are not real-world accuracy.

```powershell
python -m pip install -r ml/requirements.txt
python ml/train_classifier.py
```

For image classification, the API starts `ml/predict.py` as a persistent local Python worker on the first image request and keeps the model loaded for subsequent uploads. The trained MobileNetV2 weights and four-class label order are included under `ml/models/`; the training photos are not. It uses TensorFlow and OpenCV locally; no cloud inference is used. The model is experimental and may not generalize to real citizen photos. Follow [ml/README.md](./ml/README.md) for model details and retraining instructions:

```powershell
python -m pip install -r ml/image-requirements.txt
python ml/train.py --epochs 20 --batch-size 32
```

Training saves `ml/models/civic_mobilenetv2.keras` and its class order. The API reports an unavailable/low-confidence status instead of fabricating a category. ImageNet weights are optional public training weights and may be downloaded by Keras once; inference stays local.

## Deploy to Render

The repository includes a `render.yaml` Blueprint for the `smartnagar` web service. Its build installs the Python image-inference dependencies and configures the bundled model for CPU inference. Configure the `DEMO_*_PASSWORD` values as private environment settings. Render's ordinary service filesystem may be ephemeral; configure a persistent disk and point `SQLITE_DB_PATH` to its mount path if database files must survive redeployments. Run a single application instance against a local SQLite file. Existing data in a separately configured MongoDB database is not automatically migrated or deleted.

See [TECHNICAL_ARCHITECTURE.md](./TECHNICAL_ARCHITECTURE.md), [MODEL_TRAINING.md](./MODEL_TRAINING.md), and [TESTING_REPORT.md](./TESTING_REPORT.md) for implementation details, model setup, validation results, and remaining limitations.

## Data and licensing

- No public civic dataset is bundled. Demo users and complaints are seeded in `server.ts`; sample records use explicitly simulated weather-risk values.
- Sample photos are remote Unsplash assets. Map tiles use OpenStreetMap and display its attribution. Review the providers' current terms and attribution requirements before redistribution or production use.
- Third-party packages have individual licenses; check their license metadata and text before distribution.
- This repository has no `LICENSE` file. No license to reuse or redistribute SmartNagar's own source code is granted by this README.
