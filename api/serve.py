"""
serve.py — FastAPI inference service (runs as a Hugging Face Docker Space).

Endpoints:
  GET  /health    -> {"status": "healthy"}
  POST /predict   -> prediction JSON   (requires X-API-Key when API_KEY is set)

Input JSON:
  {
    "age": 65, "height_cm": 175, "weight_kg": 80,
    "gender": 1,        // 1=Male, 2=Female
    "ethnicity": 1,     // 1=NHW, 2=NHB, 3=NE Asian, 4=SE Asian, 5=Other
    "fev1_ml": 1850,    // pre-BD FEV1 in mL
    "fvc_ml": 3100,     // pre-BD FVC in mL
    "fef2575_ml": 950,  // pre-BD FEF25-75% in mL/s
    "smoking": "Yes"
  }

Output JSON:
  {
    "prediction": "Yes" | "No",
    "probability": 0.72,
    "threshold_used": 0.428,
    "z_scores": {"fev1": -2.67, "fvc": -1.83, "fev1fvc": -2.17, "fef2575": -2.06}
  }

Environment:
  MODEL_PATH      dir holding ensemble.joblib + threshold.json   (default /app/model)
  MODEL_REPO      HF model repo to download them from if MODEL_PATH is empty
  MODEL_REVISION  commit hash/tag of MODEL_REPO to pin (recommended: joblib = pickle)
  HF_TOKEN        read token, only needed if MODEL_REPO is private
  API_KEY         shared secret callers must send as X-API-Key (set it in production)
  PORT            listen port (default 7860, the Spaces default)
"""

import hmac
import json
import logging
import math
import os
from contextlib import asynccontextmanager
from typing import Optional

import joblib
import numpy as np
from fastapi import Depends, FastAPI, Header, HTTPException
from pydantic import BaseModel, Field, model_validator
from pyspiro import GLI_2012

log = logging.getLogger("ao-predicted")
logging.basicConfig(level=logging.INFO)

API_KEY = os.environ.get("API_KEY", "")
MODEL_VERSION = "stack_v1.0"

_ensemble = None
_threshold = 0.43
_feature_names: list = []
_gli = GLI_2012()


def _resolve_model_dir() -> str:
    """Use local files if present, otherwise download them from MODEL_REPO."""
    model_dir = os.environ.get("MODEL_PATH", "/app/model")
    needed = ["ensemble.joblib", "threshold.json"]
    if all(os.path.exists(os.path.join(model_dir, f)) for f in needed):
        return model_dir

    repo = os.environ.get("MODEL_REPO")
    if not repo:
        raise RuntimeError(
            f"Model files not found in {model_dir} and MODEL_REPO is not set."
        )
    from huggingface_hub import hf_hub_download

    token = os.environ.get("HF_TOKEN") or None
    revision = os.environ.get("MODEL_REVISION") or None
    log.info("Downloading model from %s (revision=%s)", repo, revision or "main")
    paths = [hf_hub_download(repo, f, token=token, revision=revision) for f in needed]
    return os.path.dirname(paths[0])


@asynccontextmanager
async def lifespan(app: FastAPI):
    global _ensemble, _threshold, _feature_names
    model_dir = _resolve_model_dir()
    _ensemble = joblib.load(os.path.join(model_dir, "ensemble.joblib"))
    with open(os.path.join(model_dir, "threshold.json")) as f:
        cfg = json.load(f)
    _threshold = cfg["threshold"]
    _feature_names = cfg["features"]
    if not API_KEY:
        log.warning("API_KEY is not set: /predict is open to anyone who finds the URL.")
    log.info("Model loaded | threshold=%.4f | features=%d", _threshold, len(_feature_names))
    yield


app = FastAPI(title="AO Predicted model API", lifespan=lifespan)


def require_api_key(x_api_key: Optional[str] = Header(default=None)):
    if API_KEY and not hmac.compare_digest(x_api_key or "", API_KEY):
        raise HTTPException(status_code=401, detail="Invalid or missing API key")


# ── Request schema ────────────────────────────────────────────────────────────

class PredictRequest(BaseModel):
    age:        float = Field(..., ge=18,  le=90)
    height_cm:  float = Field(..., ge=130, le=220)
    weight_kg:  float = Field(..., ge=30,  le=250)
    gender:     int   = Field(..., ge=1,   le=2)
    ethnicity:  int   = Field(1, ge=1, le=5)
    fev1_ml:    float = Field(..., ge=300, le=8000)
    fvc_ml:     float = Field(..., ge=300, le=8000)
    fef2575_ml: float = Field(..., ge=100, le=10000)
    smoking:    str   = Field(..., pattern=r"^(Yes|No)$")

    @model_validator(mode="after")
    def fev1_le_fvc(self):
        if self.fev1_ml > self.fvc_ml:
            raise ValueError("fev1_ml cannot exceed fvc_ml")
        return self


# ── GLI-2012 z-scores (pyspiro, same equations as R rspiro) ───────────────────

def compute_zscores(req: PredictRequest) -> dict:
    sex = _gli.Sex.MALE if req.gender == 1 else _gli.Sex.FEMALE
    eth = {
        1: _gli.Ethnicity.CAUCASIAN,
        2: _gli.Ethnicity.AFRICAN_AMERICAN,
        3: _gli.Ethnicity.NORTHEAST_ASIAN,
        4: _gli.Ethnicity.SOUTHEAST_ASIAN,
        5: _gli.Ethnicity.CAUCASIAN,  # "Other" -> Caucasian (GLI default)
    }[req.ethnicity]

    fev1_l = req.fev1_ml / 1000.0
    fvc_l = req.fvc_ml / 1000.0
    fef_l = req.fef2575_ml / 1000.0

    def z(param, value):
        return float(_gli.zscore(sex=sex, age=req.age, height=req.height_cm,
                                 ethnicity=eth, parameter=param, value=value))

    return {
        "fev1":    z(_gli.Parameters.FEV1,     fev1_l),
        "fvc":     z(_gli.Parameters.FVC,      fvc_l),
        "fev1fvc": z(_gli.Parameters.FEV1FVC,  fev1_l / fvc_l),
        "fef2575": z(_gli.Parameters.FEF25_75, fef_l),
    }


# ── Feature engineering (must match train.py exactly) ────────────────────────

def build_features(req: PredictRequest, z: dict) -> np.ndarray:
    fev1_z, fvc_z = z["fev1"], z["fvc"]
    fev1fvc_z, fef2575_z = z["fev1fvc"], z["fef2575"]
    smoking = 1.0 if req.smoking == "Yes" else 0.0
    age = req.age
    bmi = req.weight_kg / (req.height_cm / 100) ** 2
    male = 1.0 if req.gender == 1 else 0.0

    feature_map = {
        "fev1_z": fev1_z, "fvc_z": fvc_z, "fev1fvc_z": fev1fvc_z,
        "fef2575_z": fef2575_z, "smoking": smoking, "age": age,
        "bmi": bmi, "male": male, "height_cm": req.height_cm,
        "fev1_x_fev1fvc": fev1_z * fev1fvc_z,
        "fef_x_smoke":    fef2575_z * smoking,
        "fev1_minus_fvc": fev1_z - fvc_z,
        "fev1fvc_x_fef":  fev1fvc_z * fef2575_z,
        "log_age":        math.log(max(age, 1)),
        "age_x_fev1fvc":  age * fev1fvc_z,
        "bmi_sq":         bmi ** 2,
        "bmi_x_fvc":      bmi * fvc_z,
        "male_x_fev1fvc": male * fev1fvc_z,
    }
    # Exact column order the model was trained on
    return np.array([[feature_map[f] for f in _feature_names]])


# ── Endpoints ─────────────────────────────────────────────────────────────────

@app.get("/health")
def health():
    return {"status": "healthy", "model_version": MODEL_VERSION}


@app.post("/predict", dependencies=[Depends(require_api_key)])
def predict(req: PredictRequest):
    try:
        z = compute_zscores(req)
        prob = float(_ensemble.predict_proba(build_features(req, z))[0, 1])
    except Exception:
        log.exception("Prediction failed")
        raise HTTPException(status_code=500, detail="Prediction failed")

    return {
        "prediction": "Yes" if prob >= _threshold else "No",
        "probability": round(prob, 4),
        "threshold_used": round(_threshold, 4),
        "model_version": MODEL_VERSION,
        "z_scores": {k: round(v, 3) for k, v in z.items()},
    }


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("serve:app", host="0.0.0.0", port=int(os.environ.get("PORT", 7860)))
