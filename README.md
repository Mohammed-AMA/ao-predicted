# AO Predicted

Screening aid that estimates the probability of post-bronchodilator airflow obstruction from
pre-bronchodilator spirometry. **Not a diagnostic device.**

```
Browser (GitHub Pages)  ──►  Node API (server.ts)  ──►  Hugging Face Space (FastAPI + model)
   static React app          rate limits, admin auth,      GLI-2012 z-scores + ensemble
                             PDF report, results DB       (X-API-Key protected)
```

The browser never talks to the model directly, and no model credentials ever reach the browser.

## Configuration

Copy `.env.example` and fill it in. The important values:

| Variable | Where | Purpose |
|---|---|---|
| `MODEL_API_URL`, `MODEL_API_KEY` | Node API | Hugging Face Space URL and shared secret (`API_KEY` on the Space) |
| `ADMIN_TOKEN` | Node API | Required for `/admin` and the live socket; admin is disabled if empty |
| `ALLOWED_ORIGINS` | Node API | e.g. `https://<user>.github.io` |
| `STORE_IDENTIFIER` | Node API | `false` by default: patient identifiers are not saved |
| `API_BASE_URL` | GitHub repo *variable* | Public URL of the Node API, baked into the Pages build |

Never commit `.env`. `API_BASE_URL` is a public URL, not a secret.

## Run locally

```bash
npm install
npm run dev        # http://localhost:3000
```

## Deploy

- **Model:** see `deploy/4_upload_hf.py` (uploads the model repo and the Docker Space).
- **Frontend:** push to `main`; `.github/workflows/pages.yml` builds and publishes to GitHub Pages.
- **Node API:** any Node host (Cloud Run, Render, Fly). Its local disk is ephemeral, so use a
  hosted database (`db/schema.sql`) if results must persist.
