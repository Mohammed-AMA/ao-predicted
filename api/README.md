# Model API

FastAPI service that loads the model from Hugging Face (`MODEL_REPO`, pinned by `MODEL_REVISION`)
and serves `POST /predict` (requires `X-API-Key` = `API_KEY`) and `GET /health`.

Deploy on Render: New > Web Service > this repo > Runtime Docker > Root Directory `api`.
Environment variables:

| Name | Value |
|---|---|
| `API_KEY` | long random secret (also set as `MODEL_API_KEY` on the Node backend) |
| `MODEL_REPO` | `malmeshari1/ao-predicted` |
| `MODEL_REVISION` | `6a0037840a20f69a1a9fcb198bf9568b77625bae` |
