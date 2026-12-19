import React, { useState } from "react";
import { 
  User, 
  Ruler, 
  Wind, 
  Cigarette, 
  ChevronRight, 
  Info, 
  Loader2,
  AlertCircle
} from "lucide-react";
import { cn } from "../lib/utils";
import { apiUrl } from "../lib/api";

interface ScreeningFormProps {
  onPredict: (result: any) => void;
  language?: "en" | "ar";
}

const translations = {
  en: {
    patientIntake: "Patient Intake",
    ensembleVersion: "Ensemble v1.0 • NHANES E-G",
    demographics: "Demographics",
    patientId: "Patient Identifier (Optional)",
    ageLabel: "Age (18-90)",
    genderLabel: "Gender",
    male: "Male",
    female: "Female",
    heightLabel: "Height (cm)",
    weightLabel: "Weight (kg)",
    smokingHistory: "Smoking History",
    everSmoker: "Ever Smoker",
    neverSmoker: "Never Smoker",
    preBDSpirometry: "Pre-BD Spirometry",
    fev1Label: "FEV₁ (Liters)",
    fev1Tooltip: "Forced Expiratory Volume in 1 second. Expected range: 0.3 – 8.0 L.",
    fvcLabel: "FVC (Liters)",
    fvcTooltip: "Forced Vital Capacity. Expected range: 0.3 – 8.0 L.",
    fefLabel: "FEF₂₅₋₇₅% (L/s)",
    fefTooltip: "Mean forced expiratory flow. Expected range: 0.1 – 10.0 L/s.",
    readyToAnalyze: "Ready to analyze?",
    reviewBeforeSubmit: "Review all values before committing to the ensemble model prediction.",
    runPrediction: "Run Prediction",
  },
  ar: {
    patientIntake: "مدخلات المريض",
    ensembleVersion: "النموذج المتكامل v1.0 • NHANES E-G",
    demographics: "البيانات الديموغرافية",
    patientId: "معرف المريض (اختياري)",
    ageLabel: "العمر (18-90)",
    genderLabel: "الجنس",
    male: "ذكر",
    female: "أنثى",
    heightLabel: "الطول (سم)",
    weightLabel: "الوزن (كجم)",
    smokingHistory: "تاريخ التدخين",
    everSmoker: "مدخن سابقاً أو حالياً",
    neverSmoker: "لم يدخن أبداً",
    preBDSpirometry: "قياس ووظائف الرئة (Pre-BD)",
    fev1Label: "FEV₁ (لتر)",
    fev1Tooltip: "حجم الزفير القسري في الثانية الأولى. النطاق المتوقع: 0.3 - 8.0 لتر.",
    fvcLabel: "FVC (لتر)",
    fvcTooltip: "السعة الحيوية القسرية. النطاق المتوقع: 0.3 - 8.0 لتر.",
    fefLabel: "FEF₂₅₋₇₅% (لتر/ثانية)",
    fefTooltip: "متوسط معدل تدفق الزفير القسري. النطاق المتوقع: 0.1 - 10.0 لتر/ثانية.",
    readyToAnalyze: "جاهز للتحليل المتكامل؟",
    reviewBeforeSubmit: "يرجى مراجعة كافة القيم السريرية والقياسات قبل تشغيل النموذج التنبؤي.",
    runPrediction: "تشغيل التنبؤ",
  }
};

export default function ScreeningForm({ onPredict, language = "en" }: ScreeningFormProps) {
  const t = translations[language];
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [formData, setFormData] = useState({
    identifier: "",
    age: 65,
    gender_code: 1, // 1=Male, 2=Female
    height_cm: 175,
    weight_kg: 80,
    fev1_l_pre: 1.85,
    fvc_l_pre: 3.10,
    fef2575_l_pre: 0.95,
    smoking_status: "Yes" as "Yes" | "No",
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);

    try {
      const response = await fetch(apiUrl("/api/predict"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(formData),
      });

      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.error || data.errors?.[0]?.message || "Prediction failed");
      }

      const result = await response.json();
      onPredict({ ...result, inputs: formData });
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const { name, value, type } = e.target;
    // <select> values are strings even when numeric, so key off the field name.
    const numeric = type === "number" || name === "gender_code";
    setFormData((prev) => ({
      ...prev,
      [name]: numeric ? parseFloat(value) : value,
    }));
  };

  return (
    <div className="bg-white rounded-3xl shadow-sm border border-slate-200 p-4 md:p-6 h-full flex flex-col">
      {/* Form Header */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center mb-6 md:mb-8 pb-4 border-b border-slate-100 gap-4">
        <div className="flex items-center gap-2">
          <User className="w-5 h-5 text-indigo-500" />
          <div>
            <h2 className="text-lg md:text-xl font-bold">{t.patientIntake}</h2>
            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">{t.ensembleVersion}</p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 lg:gap-x-12 gap-y-6 md:gap-y-8 flex-grow">
        {/* Left Col: Demographics */}
        <div className="space-y-4 md:space-y-6">
          <h3 className="text-[10px] md:text-xs font-black text-slate-400 uppercase tracking-widest mt-1">{t.demographics}</h3>
          
          <div className="space-y-1">
            <label className="text-[10px] md:text-[11px] font-bold text-slate-500 uppercase">{t.patientId}</label>
            <input
              type="text"
              name="identifier"
              placeholder="e.g. ID-8821"
              value={formData.identifier}
              onChange={handleInputChange}
              className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 md:px-4 md:py-2.5 text-sm font-medium focus:ring-2 ring-indigo-100 outline-none transition-all"
            />
          </div>

          <div className="grid grid-cols-2 gap-3 md:gap-4">
            <div className="space-y-1">
              <label className="text-[10px] md:text-[11px] font-bold text-slate-500 uppercase">{t.ageLabel}</label>
              <input
                type="number"
                name="age"
                value={formData.age}
                onChange={handleInputChange}
                min={18}
                max={90}
                required
                className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 md:px-4 md:py-2.5 text-sm font-medium focus:ring-2 ring-indigo-100 outline-none transition-all"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[10px] md:text-[11px] font-bold text-slate-500 uppercase">{t.genderLabel}</label>
              <select 
                name="gender_code"
                value={formData.gender_code}
                onChange={handleInputChange}
                className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 md:px-4 md:py-2.5 text-sm font-medium outline-none"
              >
                <option value={1}>{t.male}</option>
                <option value={2}>{t.female}</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 md:gap-4">
            <div className="space-y-1">
              <label className="text-[10px] md:text-[11px] font-bold text-slate-500 uppercase">{t.heightLabel}</label>
              <input
                type="number"
                name="height_cm"
                value={formData.height_cm}
                onChange={handleInputChange}
                min={130}
                max={210}
                required
                className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 md:px-4 md:py-2.5 text-sm font-medium outline-none"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[10px] md:text-[11px] font-bold text-slate-500 uppercase">{t.weightLabel}</label>
              <input
                type="number"
                step="0.1"
                name="weight_kg"
                value={formData.weight_kg}
                onChange={handleInputChange}
                min={30}
                max={250}
                required
                className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 md:px-4 md:py-2.5 text-sm font-medium outline-none"
              />
            </div>
          </div>

          <div className="space-y-2 pt-1 md:pt-2">
            <label className="text-[10px] md:text-[11px] font-bold text-slate-500 uppercase">{t.smokingHistory}</label>
            <div className="flex gap-2 p-1 bg-slate-100 rounded-xl">
              {[
                { label: t.everSmoker, val: "Yes" },
                { label: t.neverSmoker, val: "No" }
              ].map((v) => (
                <button
                  key={v.val}
                  type="button"
                  onClick={() => setFormData(p => ({ ...p, smoking_status: v.val as any }))}
                  className={cn(
                    "flex-1 py-1.5 md:py-2 rounded-lg text-xs md:text-sm font-bold transition-all",
                    formData.smoking_status === v.val 
                      ? "bg-white text-indigo-700 shadow-sm border border-indigo-100" 
                      : "text-slate-500 hover:text-slate-700"
                  )}
                >
                  {v.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Right Col: Spirometry */}
        <div className="space-y-4 md:space-y-6">
          <h3 className="text-[10px] md:text-xs font-black text-slate-400 uppercase tracking-widest mt-1">{t.preBDSpirometry}</h3>
          
          <div className="grid grid-cols-2 gap-3 md:gap-4">
            <div className="space-y-1">
              <label className="text-[10px] md:text-[11px] font-bold text-slate-500 uppercase flex items-center gap-1">
                {t.fev1Label}
                <Tooltip text={t.fev1Tooltip} />
              </label>
              <input
                type="number"
                step="0.01"
                name="fev1_l_pre"
                value={formData.fev1_l_pre}
                onChange={handleInputChange}
                className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 md:px-4 md:py-2.5 text-sm font-mono font-bold outline-none"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[10px] md:text-[11px] font-bold text-slate-500 uppercase flex items-center gap-1">
                {t.fvcLabel}
                <Tooltip text={t.fvcTooltip} />
              </label>
              <input
                type="number"
                step="0.01"
                name="fvc_l_pre"
                value={formData.fvc_l_pre}
                onChange={handleInputChange}
                className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 md:px-4 md:py-2.5 text-sm font-mono font-bold outline-none"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-[10px] md:text-[11px] font-bold text-slate-500 uppercase flex items-center gap-1">
              {t.fefLabel}
              <Tooltip text={t.fefTooltip} />
            </label>
            <input
              type="number"
              step="0.01"
              name="fef2575_l_pre"
              value={formData.fef2575_l_pre}
              onChange={handleInputChange}
              className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 md:px-4 md:py-2.5 text-sm font-mono font-bold outline-none"
            />
          </div>
        </div>
      </div>

      {/* NEW location of "Run Prediction" area - Bottom Right / Centered */}
      <div className="mt-8 pt-6 border-t border-slate-100 flex flex-col md:flex-row items-center justify-between gap-4">
        <div className="rtl:text-right">
          <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider">{t.readyToAnalyze}</h4>
          <p className="text-[10px] text-slate-400">{t.reviewBeforeSubmit}</p>
        </div>
        <div className="w-full md:w-auto flex flex-col sm:flex-row items-center gap-3 justify-end">
          {error && (
            <div className="w-full sm:w-auto p-2.5 px-3 bg-red-50 border border-red-100 rounded-lg flex items-center gap-2 shrink-0">
              <AlertCircle className="w-3.5 h-3.5 text-red-600" />
              <p className="text-xs font-bold text-red-800">{error}</p>
            </div>
          )}
          <button
            onClick={handleSubmit}
            disabled={loading}
            className="w-full sm:w-auto px-8 py-3 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-bold shadow-lg shadow-indigo-100 flex items-center justify-center gap-2 transition-all active:scale-95 disabled:opacity-50 text-sm"
          >
            {loading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <>
                <span>{t.runPrediction}</span>
                <ChevronRight className="w-4 h-4 rtl:rotate-180" />
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}

function Tooltip({ text }: { text: string }) {
  return (
    <div className="group relative inline-block mx-1">
      <Info className="w-3.5 h-3.5 text-slate-300 hover:text-blue-400 cursor-help transition-colors" />
      <div className="opacity-0 group-hover:opacity-100 pointer-events-none absolute bottom-full left-1/2 -translate-x-1/2 mb-2 p-2 bg-slate-800 text-white text-[10px] rounded shadow-xl w-48 text-center transition-all duration-200 z-50">
        {text}
        <div className="absolute top-full left-1/2 -translate-x-1/2 border-8 border-transparent border-t-slate-800"></div>
      </div>
    </div>
  );
}
