import express from "express";
import path from "path";
import http from "http";
import { Server } from "socket.io";
import { createServer as createViteServer } from "vite";
import Database from "better-sqlite3";
import { v4 as uuidv4 } from "uuid";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { z } from "zod";
import dotenv from "dotenv";
import fs from "fs";
import crypto from "crypto";

dotenv.config();

const app = express();
// Cloud Run / most hosts sit behind one proxy; needed so rate limiting sees the real client IP.
app.set("trust proxy", 1);
const server = http.createServer(app);

// --- Configuration (all secrets come from the environment, never from code) ---
// Where the Hugging Face Space serving the model lives, e.g. https://<user>-ao-predicted-api.hf.space
const MODEL_API_URL = (process.env.MODEL_API_URL || "").replace(/\/+$/, "");
// Shared secret the Space expects in X-API-Key (set the same value as API_KEY on the Space).
const MODEL_API_KEY = process.env.MODEL_API_KEY || "";
// Only needed if the Space itself is private.
const HF_TOKEN = process.env.HF_TOKEN || "";
// Token required for /api/admin/* and the live dashboard socket. If unset, admin is disabled.
const ADMIN_TOKEN = process.env.ADMIN_TOKEN || "";
// Patient identifiers are personal data: not stored unless you explicitly opt in.
const STORE_IDENTIFIER = process.env.STORE_IDENTIFIER === "true";

function safeEqual(a: string, b: string): boolean {
  const ha = crypto.createHash("sha256").update(a).digest();
  const hb = crypto.createHash("sha256").update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

function isAdminToken(candidate: unknown): boolean {
  return !!ADMIN_TOKEN && typeof candidate === "string" && safeEqual(candidate, ADMIN_TOKEN);
}

// Minimal fixed-window in-memory rate limiter (per client IP, per process).
function rateLimit(name: string, max: number, windowMs: number): express.RequestHandler {
  const hits = new Map<string, { count: number; reset: number }>();
  setInterval(() => {
    const now = Date.now();
    for (const [k, v] of hits) if (v.reset <= now) hits.delete(k);
  }, windowMs).unref();
  return (req, res, next) => {
    const now = Date.now();
    const key = req.ip || "unknown";
    const entry = hits.get(key);
    if (!entry || entry.reset <= now) {
      hits.set(key, { count: 1, reset: now + windowMs });
      return next();
    }
    if (++entry.count > max) {
      res.setHeader("Retry-After", Math.ceil((entry.reset - now) / 1000));
      return res.status(429).json({ error: `Too many ${name} requests. Please slow down.` });
    }
    next();
  };
}

const requireAdmin: express.RequestHandler = (req, res, next) => {
  if (!ADMIN_TOKEN) return res.status(503).json({ error: "Admin access is not configured" });
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!isAdminToken(token)) return res.status(401).json({ error: "Unauthorized" });
  next();
};
// Origins allowed to call this API from a browser (e.g. the GitHub Pages site).
// Comma-separated, e.g. ALLOWED_ORIGINS="https://<user>.github.io". Same-origin
// requests (Cloud Run serving the SPA itself) don't need CORS and are unaffected.
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || "")
  .split(",")
  .map((o) => o.trim())
  .filter(Boolean);

const io = new Server(server, {
  cors: { origin: ALLOWED_ORIGINS, methods: ["GET", "POST"] },
});
const PORT = 3000;

// Only authenticated admins may open a live socket; unauthenticated clients are rejected,
// so the "update:*" broadcasts below can never reach anonymous visitors.
io.use((socket, next) => {
  if (isAdminToken(socket.handshake.auth?.token)) return next();
  next(new Error("unauthorized"));
});

// Database setup. NOTE: SQLite on a container's local disk is wiped on every redeploy/restart
// (Cloud Run included). Point DB_PATH at a persistent volume, or move to a hosted database
// (see db/schema.sql) if you need the data to survive.
const DB_PATH = process.env.DB_PATH || "screening.db";
let db: Database.Database;

try {
  db = new Database(DB_PATH);
  const integrity = db.pragma("integrity_check") as any[];
  if (integrity && integrity[0] && integrity[0].integrity_check !== "ok") {
    throw new Error("SQLite integrity_check status not ok");
  }
} catch (dbErr) {
  // Never silently delete clinical data: move the bad file aside so it can be inspected.
  console.error("Database failed its integrity check; quarantining it and starting fresh.", dbErr);
  try {
    if (fs.existsSync(DB_PATH)) {
      const quarantined = `${DB_PATH}.corrupt-${Date.now()}`;
      fs.renameSync(DB_PATH, quarantined);
      console.error("Moved corrupted database to:", quarantined);
    }
  } catch (fsErr) {
    console.error("Could not quarantine corrupted database file:", fsErr);
  }
  db = new Database(DB_PATH);
}

db.exec(`
  CREATE TABLE IF NOT EXISTS screenings (
    id TEXT PRIMARY KEY,
    timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
    identifier TEXT,
    age INTEGER,
    gender INTEGER,
    smoking_status TEXT,
    fev1_z REAL,
    fvc_z REAL,
    fev1fvc_z REAL,
    fef2575_z REAL,
    probability_obstruction REAL,
    prediction TEXT,
    risk_category TEXT
  )
`);

// Simple migration: Check if we need to rename or add the column
try {
  const columns = db.prepare("PRAGMA table_info(screenings)").all() as any[];
  const hasOld = columns.some(c => c.name === "probability_copd");
  const hasNew = columns.some(c => c.name === "probability_obstruction");
  const hasIdentifier = columns.some(c => c.name === "identifier");
  
  if (hasOld && !hasNew) {
    console.log("Migrating database column: probability_copd -> probability_obstruction");
    db.exec("ALTER TABLE screenings RENAME COLUMN probability_copd TO probability_obstruction");
  } else if (!hasNew) {
    db.exec("ALTER TABLE screenings ADD COLUMN probability_obstruction REAL");
  }

  if (!hasIdentifier) {
    console.log("Adding missing column: identifier");
    db.exec("ALTER TABLE screenings ADD COLUMN identifier TEXT");
  }
} catch (err) {
  console.error("Migration error:", err);
}

function broadcastUpdates() {
  try {
    const total = db.prepare("SELECT COUNT(*) as count FROM screenings").get() as any;
    const mean_prob = db.prepare("SELECT AVG(probability_obstruction) as avg FROM screenings").get() as any;
    const risk_counts = db.prepare("SELECT risk_category, COUNT(*) as count FROM screenings GROUP BY risk_category").all() as any[];
    const screenings = db.prepare("SELECT * FROM screenings ORDER BY timestamp DESC LIMIT 100").all();

    io.emit("update:metrics", {
      total_screenings: total.count,
      mean_probability: mean_prob.avg || 0,
      risk_distribution: risk_counts,
      model_version: "stack_v1.0"
    });

    io.emit("update:screenings", screenings);
  } catch (error) {
    console.error("Failed to broadcast updates:", error);
  }
}

app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin && ALLOWED_ORIGINS.includes(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  }
  if (req.method === "OPTIONS") return res.sendStatus(204);
  next();
});

app.use(express.json({ limit: "50kb" }));

// --- Model service client (Hugging Face Space) ---

const ModelResponseSchema = z.object({
  prediction: z.enum(["Yes", "No"]),
  probability: z.number().min(0).max(1),
  threshold_used: z.number().min(0).max(1),
  z_scores: z.object({
    fev1: z.number(),
    fvc: z.number(),
    fev1fvc: z.number(),
    fef2575: z.number(),
  }),
});

type ModelResult = {
  prediction: "Yes" | "No";
  probability_obstruction: number;
  threshold_used: number;
  risk_category: "High" | "Moderate" | "Low";
  model_source: string;
  z_scores: { fev1_z: number; fvc_z: number; fev1fvc_z: number; fef2575_z: number };
};

class ModelServiceError extends Error {
  constructor(message: string, public status = 502) {
    super(message);
  }
}

/**
 * Calls the model hosted on Hugging Face. The service computes the GLI-2012 z-scores
 * (pyspiro) and the ensemble probability, so no clinical maths is duplicated here.
 */
async function runEnsemblePrediction(inputs: z.infer<typeof PredictSchema>): Promise<ModelResult> {
  if (!MODEL_API_URL) {
    throw new ModelServiceError("Model service is not configured (MODEL_API_URL).", 503);
  }

  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (MODEL_API_KEY) headers["X-API-Key"] = MODEL_API_KEY;
  if (HF_TOKEN) headers["Authorization"] = `Bearer ${HF_TOKEN}`;

  let res: Response;
  try {
    res = await fetch(`${MODEL_API_URL}/predict`, {
      method: "POST",
      headers,
      // A sleeping free Space can take a minute or two to wake up.
      signal: AbortSignal.timeout(90_000),
      body: JSON.stringify({
        age: inputs.age,
        height_cm: inputs.height_cm,
        weight_kg: inputs.weight_kg,
        gender: inputs.gender_code, // 1 = male, 2 = female
        ethnicity: inputs.ethnicity_code,
        fev1_ml: inputs.fev1_l_pre * 1000,
        fvc_ml: inputs.fvc_l_pre * 1000,
        fef2575_ml: inputs.fef2575_l_pre * 1000,
        smoking: inputs.smoking_status,
      }),
    });
  } catch (err: any) {
    console.error("[model] request failed:", err?.name, err?.message);
    throw new ModelServiceError("The prediction service is unavailable or still waking up. Please try again shortly.", 503);
  }

  if (!res.ok) {
    // Log detail server-side; return a generic message to the client.
    console.error("[model] upstream error", res.status, (await res.text()).slice(0, 300));
    throw new ModelServiceError("The prediction service returned an error.", 502);
  }

  const parsed = ModelResponseSchema.safeParse(await res.json());
  if (!parsed.success) {
    console.error("[model] unexpected response shape:", parsed.error.issues);
    throw new ModelServiceError("The prediction service returned an unexpected response.", 502);
  }
  const m = parsed.data;

  const risk_category = m.probability >= m.threshold_used ? "High" : m.probability >= 0.2 ? "Moderate" : "Low";
  return {
    prediction: m.prediction,
    probability_obstruction: m.probability,
    threshold_used: m.threshold_used,
    risk_category,
    model_source: "HuggingFace_Space",
    z_scores: {
      fev1_z: m.z_scores.fev1,
      fvc_z: m.z_scores.fvc,
      fev1fvc_z: m.z_scores.fev1fvc,
      fef2575_z: m.z_scores.fef2575,
    },
  };
}

// --- API Endpoints ---

const PredictSchema = z.object({
  identifier: z.string().trim().max(64).optional(),
  age: z.coerce.number().min(18).max(90),
  gender_code: z.coerce.number().refine((v) => v === 1 || v === 2),
  height_cm: z.coerce.number().min(130).max(210),
  weight_kg: z.coerce.number().min(30).max(250),
  fev1_l_pre: z.coerce.number().min(0.3).max(8),
  fvc_l_pre: z.coerce.number().min(0.3).max(8),
  fef2575_l_pre: z.coerce.number().min(0.1).max(10),
  smoking_status: z.enum(["Yes", "No"]),
  ethnicity_code: z.coerce.number().int().min(1).max(5).optional().default(1),
});

app.get("/api/health", (req, res) => {
  res.json({ status: "ok", timestamp: new Date().toISOString() });
});

// Every prediction costs a model-service call, so cap it per client.
app.post("/api/predict", rateLimit("prediction", 20, 60_000), async (req, res) => {
  try {
    const input = PredictSchema.parse(req.body);

    if (input.fev1_l_pre > input.fvc_l_pre) {
      return res.status(422).json({ error: "FEV1 cannot be greater than FVC" });
    }

    const result = await runEnsemblePrediction(input);
    const { fev1_z, fvc_z, fev1fvc_z, fef2575_z } = result.z_scores;

    const session_id = uuidv4();

    // Log to DB (the identifier is only persisted when STORE_IDENTIFIER=true)
    db.prepare(`
      INSERT INTO screenings (id, identifier, age, gender, smoking_status, fev1_z, fvc_z, fev1fvc_z, fef2575_z, probability_obstruction, prediction, risk_category)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      session_id, STORE_IDENTIFIER ? input.identifier || null : null, input.age, input.gender_code, input.smoking_status,
      fev1_z, fvc_z, fev1fvc_z, fef2575_z, result.probability_obstruction, result.prediction, result.risk_category
    );

    broadcastUpdates();

    console.log("Prediction success for session:", session_id);
    res.json({
      prediction: result.prediction,
      probability_obstruction: result.probability_obstruction,
      threshold_used: result.threshold_used,
      risk_category: result.risk_category,
      model_source: result.model_source,
      z_scores: { fev1_z, fvc_z, fev1fvc_z, fef2575_z },
      lln_flags: {
        fev1fvc_below_lln: fev1fvc_z < -1.645
      },
      model_version: "stack_v1.0",
      session_id
    });

  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(422).json({ errors: error.issues });
    }
    if (error instanceof ModelServiceError) {
      return res.status(error.status).json({ error: error.message });
    }
    console.error("Prediction error:", error);
    res.status(500).json({ error: "Internal Server Error" });
  }
});

app.post("/api/predict/pdf", rateLimit("report", 20, 60_000), async (req, res) => {
  try {
    const data = req.body; // Expecting complete prediction result + inputs
    
    const pdfDoc = await PDFDocument.create();
    const page = pdfDoc.addPage([600, 800]);
    const { width, height } = page.getSize();
    const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
    const boldFont = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

    // Subtle header block
    page.drawRectangle({
      x: 0,
      y: height - 100,
      width: width,
      height: 100,
      color: rgb(0.96, 0.97, 0.98),
    });

    page.drawText("AO Predicted Clinical Report", { x: 50, y: height - 50, size: 24, font: boldFont, color: rgb(0.3, 0.3, 0.7) });
    if (data.identifier) {
      page.drawText(`Patient ID: ${data.identifier}`, { x: 50, y: height - 72, size: 10, font: boldFont, color: rgb(0.2, 0.2, 0.2) });
      page.drawText(`Session: ${data.session_id.slice(0, 12)}`, { x: 200, y: height - 72, size: 10, font, color: rgb(0.4, 0.4, 0.4) });
    } else {
      page.drawText(`Session: ${data.session_id.slice(0, 12)}`, { x: 50, y: height - 72, size: 10, font, color: rgb(0.4, 0.4, 0.4) });
    }
    page.drawText(`Issued: ${new Date().toLocaleString()}`, { x: width - 200, y: height - 72, size: 10, font, color: rgb(0.4, 0.4, 0.4) });

    let y = height - 140;

    // Patient Information
    page.drawText("Patient Metrics", { x: 50, y, size: 14, font: boldFont });
    y -= 25;
    page.drawText(`Age: ${data.inputs.age} yrs`, { x: 50, y, size: 11, font });
    page.drawText(`Gender: ${data.inputs.gender_code === 1 ? 'Male' : 'Female'}`, { x: 150, y, size: 11, font });
    page.drawText(`Height: ${data.inputs.height_cm} cm`, { x: 280, y, size: 11, font });
    page.drawText(`Smoking: ${data.inputs.smoking_status}`, { x: 400, y, size: 11, font });

    y -= 45;
    
    // Prediction Results Section
    page.drawText("Risk Analysis & Prediction", { x: 50, y, size: 14, font: boldFont });
    y -= 30;

    // Visual Risk Indicator Bar
    const barWidth = 400;
    const barHeight = 18;
    const barX = 50;
    
    page.drawRectangle({
      x: barX,
      y: y - 5,
      width: barWidth,
      height: barHeight,
      color: rgb(0.94, 0.95, 0.96),
    });

    let riskColor = rgb(0.06, 0.72, 0.51); // Green
    if (data.risk_category === 'Moderate') riskColor = rgb(0.96, 0.62, 0.04); // Amber
    if (data.risk_category === 'High') riskColor = rgb(0.9, 0.2, 0.2); // Red

    page.drawRectangle({
      x: barX,
      y: y - 5,
      width: barWidth * data.probability_obstruction,
      height: barHeight,
      color: riskColor,
    });

    page.drawText(`${(data.probability_obstruction * 100).toFixed(1)}% Probability`, { 
      x: barX + (barWidth * data.probability_obstruction) + 10, 
      y: y + 1, 
      size: 10, 
      font: boldFont,
      color: riskColor
    });

    y -= 35;
    page.drawText("Model Outcome:", { x: 50, y, size: 11, font: boldFont });
    page.drawText(data.prediction, { x: 150, y, size: 11, font });
    page.drawText("Risk Category:", { x: 300, y, size: 11, font: boldFont });
    page.drawText(data.risk_category, { x: 390, y, size: 11, font: boldFont, color: riskColor });

    y -= 50;
    // Z-Scores Table
    page.drawText("Lung Function (GLI-2012 Z-Scores)", { x: 50, y, size: 14, font: boldFont });
    y -= 25;
    
    const drawRow = (label: string, value: number, measuredVal: string) => {
      page.drawText(label, { x: 60, y, size: 10, font });
      page.drawText(measuredVal, { x: 160, y, size: 10, font });
      page.drawText(value.toFixed(2), { x: 260, y, size: 10, font: boldFont });
      
      const zBarWidth = 120;
      const zBarX = 320;
      page.drawRectangle({ x: zBarX, y: y - 2, width: zBarWidth, height: 10, color: rgb(0.96, 0.96, 0.97) });
      
      // Normalized position for z-score (-4 to +4 range)
      const normalizedPos = Math.max(0, Math.min(1, (value + 4) / 8)); 
      page.drawCircle({
        x: zBarX + (normalizedPos * zBarWidth),
        y: y + 3,
        size: 3.5,
        color: value < -1.645 ? rgb(0.8, 0, 0) : rgb(0, 0.5, 0)
      });
      y -= 18;
    };

    drawRow("FEV1", data.z_scores.fev1_z, data.inputs.fev1_l_pre + " L");
    drawRow("FVC", data.z_scores.fvc_z, data.inputs.fvc_l_pre + " L");
    drawRow("FEV1/FVC", data.z_scores.fev1fvc_z, (data.inputs.fev1_l_pre / data.inputs.fvc_l_pre).toFixed(2));
    drawRow("FEF25-75", data.z_scores.fef2575_z, data.inputs.fef2575_l_pre + " L/s");

    y -= 45;
    page.drawText("Clinical Guidance", { x: 50, y, size: 14, font: boldFont });
    y -= 20;

    const guidanceNotes = [
      data.risk_category === "High" 
        ? "• Immediate referral for post-bronchodilator spirometry is strongly recommended."
        : data.risk_category === "Moderate"
        ? "• Clinical monitoring required. Consider repeat testing if symptoms persist or worsen."
        : "• No current evidence of obstruction. Maintain standard health monitoring.",
      "• This is a clinical screening aid powered by a stacked ensemble model (AUC 0.91).",
      "• It is NOT a diagnostic replacement for post-bronchodilator spirometry.",
      "• Final diagnosis must be confirmed by a licensed clinician per GOLD guidelines."
    ];
    
    guidanceNotes.forEach(note => {
      page.drawText(note, { x: 50, y, size: 9, font, color: rgb(0.2, 0.2, 0.2) });
      y -= 15;
    });

    const pdfBytes = await pdfDoc.save();
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename=AO_Predicted_Report_${data.session_id.slice(0,8)}.pdf`);
    res.send(Buffer.from(pdfBytes));

  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Failed to generate PDF" });
  }
});

app.get("/api/admin/metrics", rateLimit("admin", 60, 60_000), requireAdmin, (req, res) => {
  const total = db.prepare("SELECT COUNT(*) as count FROM screenings").get() as any;
  const mean_prob = db.prepare("SELECT AVG(probability_obstruction) as avg FROM screenings").get() as any;
  const risk_counts = db.prepare("SELECT risk_category, COUNT(*) as count FROM screenings GROUP BY risk_category").all() as any[];
  
  res.json({
    total_screenings: total.count,
    mean_probability: mean_prob.avg || 0,
    risk_distribution: risk_counts,
    model_version: "stack_v1.0"
  });
});

app.get("/api/admin/screenings", rateLimit("admin", 60, 60_000), requireAdmin, (req, res) => {
  const screenings = db.prepare("SELECT * FROM screenings ORDER BY timestamp DESC LIMIT 100").all();
  res.json(screenings);
});

async function startServer() {
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  server.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
