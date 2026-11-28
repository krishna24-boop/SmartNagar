# Integration Testing Report

## Environment and commands

Validation was performed on Windows with Node.js 24.21.0, npm 11.19.0, and Python 3.12.10.

| Command/check | Result |
| --- | --- |
| `npm install` | Passed after changing the direct `esbuild` dev dependency from `^0.25.0` to `^0.28.0`, matching Vite 8's peer range. npm reported two audit advisories (one moderate, one high), an install-script approval warning, and a transient Windows cleanup `EPERM` warning; no `npm audit fix` was applied. |
| `npm run lint` | Passed; TypeScript completed with no diagnostics. |
| `npm test` | Passed: 13/13 TypeScript tests (classifier, severity/Hindi generation, priority/duplicates/weather labels, SQLite persistence). |
| `npm run build` | Passed with Vite 8.3.4. Vite emitted a native-config-loader `__dirname` warning and a 513.50 kB JavaScript chunk-size warning. |
| `python -m unittest discover -s ml -p test_predict.py` | Passed: 3/3 tests for invalid image data and explicit missing-model behavior. |
| External API scan | No Gemini, OpenAI, Claude, or Open-Meteo references/dependencies found in source/configuration after removing the stale Gemini metadata capability. Internal `/api/...` endpoints remain in use. |

The root `esbuild` version change also allowed the Render build command to drop `--legacy-peer-deps`. `render.yaml` still needs a persistent disk for durable SQLite data on an ephemeral service filesystem.

## Workflow verification

API checks were run against an isolated Express server using a disposable SQLite database and test-only demo passwords:

- Citizen login returned login and diagnosis tokens.
- `/api/ai/diagnose` returned `aiProvider: "local"`, correctly classified an English drainage complaint, and returned `imagePrediction.status: "unavailable"` because no trained image model was installed.
- Complaint creation returned HTTP 201 and a tracking ID. A nearby same-category, similar-description submission returned a duplicate suggestion rather than merging.
- The department account received the complaint without citizen identity fields.
- Department status changes, resolution note, and resolution photo were accepted; the citizen complaint response reflected the saved result.
- Admin user and analytics endpoints returned records.

Browser checks against the same isolated service:

- Citizen login rendered the complaint form.
- A disposable 1×1 PNG upload rendered an image preview and a low sharpness score/warning. Local text diagnosis generated the Hindi draft and safety/priority reasons. With no image model, the interface requested manual department confirmation.
- Department auto-assignment regression check: an English drainage description was classified as `jal` and automatically preselected Water & Drainage. Because the image model is unavailable, the citizen still had to confirm the suggested department; confirming it enabled submission.
- After confirming the department and continuing with the warning image, the complaint was submitted through the UI and displayed a successful tracking ID.
- Department login rendered its priority-sorted list, status filters, map container, status modal, resolution note, gallery upload, and camera option. The separate API workflow verified the status/photo persistence.
- Admin login rendered user and complaint tables after API data loaded.

The 1×1 PNG was only an integration fixture; it is not a civic sample or evidence of image-classification accuracy. Camera hardware capture was not tested. No civic image-model training or real image-category prediction was claimed. The illustrative text-model training command was not rerun because a local joblib artifact already existed; it was left untouched and is not loaded by the backend.

## Remaining limitations and blockers

1. **Image model/data:** No civic image dataset or four-class trained model is present. The image pipeline and fallback are integrated, but pothole/garbage/drainage/streetlight predictions cannot be validated until representative, permitted training and validation photos are provided and the model is trained.
2. **Offline behavior:** The app was not certified fully offline. Leaflet styling comes from unpkg, map tiles from OpenStreetMap, demo photos from Unsplash, and default ImageNet training weights may download. Rule-based classification, SQLite, and local inference do not require paid AI/weather APIs.
3. **Camera:** The citizen and department camera controls are present, but actual device camera permissions/capture need testing on target phones/browsers.
4. **Authentication is not production-safe:** Passwords are plain text, bearer tokens are user IDs, and admin endpoints/UI return password fields. Do not deploy with real citizens until this is replaced by password hashing, signed/expiring sessions, and password-free admin APIs.
5. **Deployment/storage:** SQLite is a single-instance local-file database. Render needs persistent storage for restart/redeploy durability; multi-instance shared-database behavior was not tested.
6. **Dependency advisories:** npm reported one moderate and one high audit advisory. They were not auto-fixed as part of this QA change.
7. **Build warnings:** The existing Vite `__dirname` native-loader warning and large-chunk warning remain; they did not fail the build.

The results verify the tested local paths only. They do not certify production security, real-world model quality, multi-instance operation, or complete offline operation.
