# AO Predicted

Screening aid that estimates the probability of post-bronchodilator airflow obstruction from
pre-bronchodilator spirometry. **Not a diagnostic device.**

```
Browser  ──►  Node app (server.ts, serves the React UI)  ──►  Model API (api/, FastAPI)
              rate limits, admin auth, PDF report,            GLI-2012 z-scores + ensemble,
              results DB                                       X-API-Key protected
                                                                      │
                                                          model files: Hugging Face Hub
```

The browser never talks to the model API directly, and no model credentials reach the browser.

## Configuration

Copy `.env.example` and fill it in. The important values:

| Variable | Where | Purpose |
|---|---|---|
| `MODEL_API_URL`, `MODEL_API_KEY` | Node app | URL of the model API and its shared secret (`API_KEY` on the model API) |
| `ADMIN_TOKEN` | Node app | Required for `/admin` and the live socket; admin is disabled if empty |
| `STORE_IDENTIFIER` | Node app | `false` by default: patient identifiers are not saved |
| `DB_PATH` | Node app | SQLite file location (resets on redeploy unless on a persistent volume) |
| `API_KEY`, `MODEL_REPO`, `MODEL_REVISION` | Model API (`api/`) | Shared secret, Hugging Face model repo, and the pinned commit to load |

Never commit `.env`.

## Run locally

```bash
npm install
npm run dev        # http://localhost:3000
```

## Deploy

- **Model files:** published on the Hugging Face Hub (`malmeshari1/ao-predicted`).
- **Model API:** the `api/` folder is a Docker service (see `api/README.md`); it downloads the pinned
  model from Hugging Face at startup.
- **Node app:** deployed from Google AI Studio. Its local disk is ephemeral, so use a hosted
  database (`db/schema.sql`) if results must persist.
