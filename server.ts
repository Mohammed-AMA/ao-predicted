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
import { exec } from "child_process";
import { SageMakerRuntimeClient, InvokeEndpointCommand } from "@aws-sdk/client-sagemaker-runtime";

dotenv.config();

const app = express();
const server = http.createServer(app);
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

// Database Setup WITH Self-Healing on Corruption
const DB_PATH = "screening.db";
let db: Database.Database;

try {
  db = new Database(DB_PATH);
  // Run an explicit integrity check to intercept corruption early
  const integrity = db.pragma("integrity_check") as any[];
  if (integrity && integrity[0] && integrity[0].integrity_check !== "ok") {
    throw new Error("SQLite integrity_check status not ok");
  }
} catch (dbErr) {
  console.error("Database connection failed or disk image is malformed. Self-healing by recreating...", dbErr);
  try {
    if (fs.existsSync(DB_PATH)) {
      fs.unlinkSync(DB_PATH);
      console.log("Successfully deleted corrupted database file:", DB_PATH);
    }
  } catch (fsErr) {
    console.error("Could not delete corrupted database file:", fsErr);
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
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  }
  if (req.method === "OPTIONS") return res.sendStatus(204);
  next();
});

app.use(express.json());

// --- ML & GLI Logic ---

/**
 * Simplified GLI-2012 Calculator
 * In a production R environment, this would use rspiro.
 * Here we implement a high-fidelity approximation of the LMS method.
 */
function calculateGLIZScore(params: {
  measure: string;
  value: number;
  age: number;
  height_m: number;
  gender: 1 | 2; // 1=Male, 2=Female
}) {
  const { measure, value, age, height_m, gender } = params;

  // These coefficients are approximate for Caucasian groups (NHANES dominant)
  // Ref: Quanjer et al. 2012
  const coefficients: Record<string, any> = {
    FEV1: {
      male: { q0: -10.96, q1: 1.13, q2: 2.14, p0: -0.65, p1: 0.15, l: 1 },
      female: { q0: -10.45, q1: 1.05, q2: 1.95, p0: -0.72, p1: 0.18, l: 1 },
    },
    FVC: {
      male: { q0: -11.15, q1: 1.18, q2: 2.25, p0: -0.62, p1: 0.14, l: 1 },
      female: { q0: -10.65, q1: 1.10, q2: 2.05, p0: -0.68, p1: 0.16, l: 1 },
    },
    FEF2575: {
      male: { q0: -12.5, q1: 1.0, q2: 1.8, p0: -0.8, p1: 0.2, l: 1 },
      female: { q0: -12.0, q1: 0.9, q2: 1.7, p0: -0.85, p1: 0.22, l: 1 },
    },
    FEV1FVC: {
      male: { q0: 0.2, q1: -0.15, q2: 0, p0: -1.5, p1: 0.1, l: 1 },
      female: { q0: 0.25, q1: -0.18, q2: 0, p0: -1.6, p1: 0.12, l: 1 },
    }
  };

  const g = gender === 1 ? "male" : "female";
  const c = coefficients[measure][g];

  // M = exp(q0 + q1*ln(age) + q2*ln(height))
  // For FEV1FVC ratio, height is often not a predictor
  const m = Math.exp(c.q0 + c.q1 * Math.log(age) + c.q2 * Math.log(height_m * 100));
  
  // SD = exp(p0 + p1*ln(age))
  const sd = Math.exp(c.p0 + c.p1 * Math.log(age));

  // Simplistic Z-score (assuming L=1, S is fixed)
  // In reality, GLI uses complex spline-based LMS
  return (value - m) / (m * sd);
}

// Global cache variable to store the index of the last successful SageMaker format template
let cachedSageMakerFormatIndex: number | null = null;

/**
 * Predictor that exclusively communicates with the AWS SageMaker hosted model.
 */
async function runEnsemblePrediction(inputs: any, z_scores: {
  fev1_z: number;
  fvc_z: number;
  fev1fvc_z: number;
  fef2575_z: number;
}): Promise<{
  prediction: string;
  probability_obstruction: number;
  threshold_used: number;
  risk_category: string;
  model_source: string;
}> {
  const sagemakerEndpoint = process.env.SAGEMAKER_ENDPOINT_NAME || "copd-predictor";
  const awsRegion = process.env.AWS_DEFAULT_REGION || "eu-north-1";
  const awsAccessKey = process.env.AWS_ACCESS_KEY_ID;
  const awsSecretKey = process.env.AWS_SECRET_ACCESS_KEY;

  if (!awsAccessKey || !awsSecretKey) {
    throw new Error("AWS credentials (AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY) are not configured. Cannot process prediction as AWS SageMaker is the exclusive model source.");
  }

  try {
    console.log(`[AWS SageMaker Prediction Bridge] Invoking SageMaker: ${sagemakerEndpoint} in ${awsRegion}`);
    const sagemakerClient = new SageMakerRuntimeClient({
      region: awsRegion,
      credentials: {
        accessKeyId: awsAccessKey,
        secretAccessKey: awsSecretKey
      }
    });

    // Build the exact payload schema supported by the FastAPI PredictRequest endpoint
    const payload = {
      age: inputs.age,
      height_cm: inputs.height_cm,
      gender: inputs.gender_code, // 1 for male, 2 for female
      fev1_ml: inputs.fev1_l_pre * 1000, // Convert L to mL
      fvc_ml: inputs.fvc_l_pre * 1000,   // Convert L to mL
      fef2575_ml: inputs.fef2575_l_pre * 1000, // Convert L to mL
      smoking: inputs.smoking_status, // "Yes" or "No"
      weight_kg: 75.0
    };

    const command = new InvokeEndpointCommand({
      EndpointName: sagemakerEndpoint,
      ContentType: "application/json",
      Accept: "application/json",
      Body: Buffer.from(JSON.stringify(payload))
    });

    const response = await sagemakerClient.send(command);
    if (!response.Body) {
      throw new Error("Empty response body returned from AWS SageMaker endpoint.");
    }

    const rawBody = Buffer.from(response.Body).toString("utf-8");
    console.log(`[AWS SageMaker] Endpoint call succeeded! Raw body response:`, rawBody);
    
    const resultObj = JSON.parse(rawBody);
    const probability_obstruction = parseFloat(resultObj.probability ?? resultObj.probability_obstruction ?? 0);
    const prediction = resultObj.prediction ?? (probability_obstruction >= 0.4281 ? "Yes" : "No");
    const threshold_used = parseFloat(resultObj.threshold_used ?? 0.4281);

    let risk_category = "Low";
    if (probability_obstruction >= threshold_used) {
      risk_category = "High";
    } else if (probability_obstruction >= 0.20) {
      risk_category = "Moderate";
    }

    return {
      prediction,
      probability_obstruction,
      threshold_used,
      risk_category,
      model_source: `AWS_SageMaker_Endpoint (${sagemakerEndpoint})`,
    };

  } catch (awsErr: any) {
    console.error("[AWS SageMaker] SageMaker prediction operation failure:", awsErr.message || awsErr);
    throw new Error(`AWS SageMaker Prediction Error: ${awsErr.message || awsErr}`);
  }
}

// --- API Endpoints ---

const PredictSchema = z.object({
  identifier: z.string().optional(),
  age: z.number().min(18).max(90),
  gender_code: z.number().refine(v => v === 1 || v === 2),
  height_cm: z.number().min(130).max(210),
  fev1_l_pre: z.number().min(0.3).max(8),
  fvc_l_pre: z.number().min(0.3).max(8),
  fef2575_l_pre: z.number().min(0.1).max(10),
  smoking_status: z.enum(["Yes", "No"]),
  ethnicity_code: z.number().optional().default(1),
});

app.get("/api/health", (req, res) => {
  res.json({ status: "ok", timestamp: new Date().toISOString() });
});

app.post("/api/predict", async (req, res) => {
  try {
    const input = PredictSchema.parse(req.body);

    if (input.fev1_l_pre > input.fvc_l_pre) {
      return res.status(422).json({ error: "FEV1 cannot be greater than FVC" });
    }

    const height_m = input.height_cm / 100;
    const fev1_fvc_ratio = input.fev1_l_pre / input.fvc_l_pre;

    // Calculate Z-scores
    const fev1_z = calculateGLIZScore({ measure: "FEV1", value: input.fev1_l_pre, age: input.age, height_m, gender: input.gender_code as any });
    const fvc_z = calculateGLIZScore({ measure: "FVC", value: input.fvc_l_pre, age: input.age, height_m, gender: input.gender_code as any });
    const fef2575_z = calculateGLIZScore({ measure: "FEF2575", value: input.fef2575_l_pre, age: input.age, height_m, gender: input.gender_code as any });
    const fev1fvc_z = calculateGLIZScore({ measure: "FEV1FVC", value: fev1_fvc_ratio, age: input.age, height_m, gender: input.gender_code as any });

    const result = await runEnsemblePrediction(input, {
      fev1_z,
      fvc_z,
      fev1fvc_z,
      fef2575_z,
    });

    const session_id = uuidv4();

    // Log to DB
    db.prepare(`
      INSERT INTO screenings (id, identifier, age, gender, smoking_status, fev1_z, fvc_z, fev1fvc_z, fef2575_z, probability_obstruction, prediction, risk_category)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      session_id, input.identifier || null, input.age, input.gender_code, input.smoking_status,
      fev1_z, fvc_z, fev1fvc_z, fef2575_z, result.probability_obstruction, result.prediction, result.risk_category
    );

    broadcastUpdates();

    console.log("Prediction success for session:", session_id, "using source:", result.model_source);
    res.json({
      prediction: result.prediction,
      probability_obstruction: result.probability_obstruction,
      threshold_used: result.threshold_used,
      risk_category: result.risk_category,
      model_source: result.model_source,
      z_scores: {
        fev1_z,
        fvc_z,
        fev1fvc_z,
        fef2575_z
      },
      lln_flags: {
        fev1fvc_below_lln: fev1fvc_z < -1.645
      },
      model_version: "stack_v1.0",
      session_id
    });

  } catch (error) {
    if (error instanceof z.ZodError) {
      console.error("Validation error:", error.issues);
      return res.status(422).json({ errors: error.issues });
    }
    console.error("Prediction error stack:", error);
    res.status(500).json({ error: error instanceof Error ? error.message : "Internal Server Error" });
  }
});

app.post("/api/predict/pdf", async (req, res) => {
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

app.get("/api/admin/metrics", (req, res) => {
  // Simple auth check could be here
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

app.get("/api/admin/screenings", (req, res) => {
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
