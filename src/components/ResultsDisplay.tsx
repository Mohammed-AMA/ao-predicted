import React, { useState } from "react";
import { motion } from "motion/react";
import { 
  Download, 
  FileText, 
  AlertTriangle, 
  CheckCircle2, 
  ArrowRight,
  Info,
  TrendingDown,
  Activity,
  FileSearch,
  Loader2,
  Mail,
  MessageCircle
} from "lucide-react";
import { cn } from "../lib/utils";
import { apiUrl } from "../lib/api";

interface ResultsDisplayProps {
  result: any;
  language?: "en" | "ar";
}

const translations = {
  en: {
    predRisk: "Pred. Risk Category",
    prob: "Prob.",
    modelPredictsText: "The ensemble model predicts a ",
    likelihoodText: " likelihood of post-bronchodilator airflow obstruction.",
    generatePdf: "Generate Patient PDF",
    emailBtn: "Email",
    whatsappBtn: "WhatsApp",
    zScoresTitle: "Computed GLI-2012 Z-Scores",
    nextStepsTitle: "Recommended Next Steps",
    riskHigh: "High",
    riskModerate: "Moderate",
    riskLow: "Low",
    engineLabel: "Prediction Source"
  },
  ar: {
    predRisk: "فئة المخاطر المتوقعة",
    prob: "احتمالية",
    modelPredictsText: "يتوقع النموذج المتكامل احتمالية ",
    likelihoodText: " لحدوث انسداد في مجرى الهواء بعد استخدام موسع الشعب الهوائية.",
    generatePdf: "تصدير تقرير المريض (PDF)",
    emailBtn: "بريد إلكتروني",
    whatsappBtn: "واتساب",
    zScoresTitle: "نتائج انحرافات Z-Scores المحسوبة (GLI-2012)",
    nextStepsTitle: "الخطوات التالية الموصى بها",
    riskHigh: "عالية",
    riskModerate: "متوسطة",
    riskLow: "منخفضة",
    engineLabel: "مصدر التنبؤ"
  }
};

export default function ResultsDisplay({ result, language = "en" }: ResultsDisplayProps) {
  const [downloading, setDownloading] = useState(false);
  const t = translations[language];

  const getEngineLabel = (src: string) => {
    if (src && src.startsWith("AWS_SageMaker_Endpoint")) {
      return language === "ar" ? "نموذج AWS SageMaker (نشط)" : "AWS SageMaker Endpoint (Active)";
    }
    switch (src) {
      case "R_Plumber_API":
      case "plumber_rds_file":
      case "R_Plumber_microservice":
        return language === "ar" ? "خادم R Plumber (نشط)" : "R Plumber Service (Active)";
      case "Local_Rscript_RDS":
      case "local_r_subprocess":
      case "rds_file":
        return language === "ar" ? "نظام R Subprocess (predict.R) [نشط]" : "R Subprocess (predict.R) [Active]";
      case "Native_JS_Ensemble_Backup":
      default:
        return language === "ar" ? "النموذج المتكامل الرياضي (JS)" : "Native JS Stacked Ensemble (Backup)";
    }
  };

  const getRiskStyles = (riskCategory: string) => {
    switch (riskCategory) {
      case "High":
        return {
          bg: "bg-red-50 border-red-100",
          text: "text-red-700",
          badge: "bg-red-600",
          icon: <AlertTriangle className="w-8 h-8 text-red-600" />,
          actions: language === "ar" ? [
            "جدولة فحص قياس وظائف الرئة بعد موسع الشعب الهوائية للسبيل التأكيدي (معيار GOLD).",
            "بدء جلسات الإرشاد للإقلاع عن التدخين إذا كان المريض مدخناً حالياً.",
            "مراجعة الأعراض التنفسية للمريض (ضيق التنفس، السعال المزمن)."
          ] : [
            "Schedule confirmatory post-BD spirometry (GOLD standard).",
            "Initiate smoking cessation counseling if current smoker.",
            "Review respiratory symptoms (dyspnea, chronic cough)."
          ]
        };
      case "Moderate":
        return {
          bg: "bg-amber-50 border-amber-100",
          text: "text-amber-700",
          badge: "bg-amber-500",
          icon: <Activity className="w-8 h-8 text-amber-500" />,
          actions: language === "ar" ? [
            "مراعاة عوامل الخطر الثانوية، وإعادة الفحص في غضون 3 أشهر.",
            "تقييم التعرضات المهنية أو المهيجات البيئية المحيطة والعملية.",
            "تحقق من كيفية استخدام البخاخ المستنشق إذا كان موصوفاً سابقاً للمريض."
          ] : [
            "Consider secondary risk factors; repeat testing in 3 months.",
            "Assess for occupational exposures or triggers.",
            "Review inhaler technique if already prescribed."
          ]
        };
      default:
        return {
          bg: "bg-emerald-50 border-emerald-100",
          text: "text-emerald-700",
          badge: "bg-emerald-600",
          icon: <CheckCircle2 className="w-8 h-8 text-emerald-600" />,
          actions: language === "ar" ? [
            "طمأنة المريض؛ خطر حدوث انسداد في مجرى الهواء منخفض في الوقت الحالي.",
            "التحقق من الأسباب البديلة الأخرى والبحث عن مسببات للأعراض التنفسية.",
            "معالجة عوامل الخطر القابلة للتعديل والتحسين (الوزن، مستوى النشاط البدني)."
          ] : [
            "Reassure patient; low risk of airflow obstruction at this time.",
            "Screen for alternative causes of respiratory symptoms.",
            "Address modifiable risk factors (weight, activity level)."
          ]
        };
    }
  };

  const risk = getRiskStyles(result.risk_category);

  const getRiskCategoryTranslated = (cat: string) => {
    if (language === "ar") {
      if (cat === "High") return t.riskHigh;
      if (cat === "Moderate") return t.riskModerate;
      return t.riskLow;
    }
    return cat;
  };

  const downloadPDF = async () => {
    setDownloading(true);
    try {
      const response = await fetch(apiUrl("/api/predict/pdf"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(result),
      });
      if (!response.ok) throw new Error("PDF generation failed");
      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `Obstruction_Report_${result.session_id.slice(0, 8)}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
    } catch (err) {
      console.error(err);
      alert(language === "ar" ? "تعذر تصدير تقرير PDF." : "Could not generate PDF report.");
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-4 font-sans">
      
      {/* Result Overview Bento Box */}
      <section className="md:col-span-6 bg-white rounded-3xl border border-slate-200 shadow-sm p-4 md:p-6 flex flex-col min-h-[240px] md:min-h-[280px]">
        <div className="flex justify-between items-center mb-4 md:mb-6">
          <h3 className="text-[10px] md:text-xs font-bold text-slate-400 uppercase tracking-widest">{t.predRisk}</h3>
          <span className={cn("px-2 py-1 md:px-3 md:py-1 rounded-full text-[9px] md:text-[10px] font-bold uppercase tracking-wider text-white", risk.badge)}>
            {getRiskCategoryTranslated(result.risk_category)} {language === "ar" ? "" : "Risk"}
          </span>
        </div>
        <div className="flex flex-col sm:flex-row gap-6 md:gap-8 items-center flex-grow">
          {/* Circular Gauge */}
          <div className="w-24 h-24 md:w-32 md:h-32 rounded-full border-8 border-slate-50 flex items-center justify-center relative shrink-0">
            <svg className="absolute w-full h-full -rotate-90">
               <circle cx="50%" cy="50%" r="44%" stroke="#f1f5f9" strokeWidth="8" fill="transparent" />
               <circle 
                cx="50%" cy="50%" r="44%" 
                stroke={result.risk_category === 'High' ? '#ef4444' : result.risk_category === 'Moderate' ? '#f59e0b' : '#10b981'} 
                strokeWidth="8" 
                fill="transparent" 
                strokeDasharray="280" 
                strokeDashoffset={280 - (280 * result.probability_obstruction)} 
                strokeLinecap="round"
               />
            </svg>
            <div className="text-center">
              <div className="text-xl md:text-2xl font-black leading-none">{(result.probability_obstruction * 100).toFixed(0)}%</div>
              <div className="text-[8px] uppercase font-bold text-slate-400 mt-0.5 md:mt-1">{t.prob}</div>
            </div>
          </div>
          <div className="flex-grow space-y-3 md:space-y-4 w-full text-center sm:text-left rtl:sm:text-right">
            <div>
              <p className="text-xs md:text-sm text-slate-600 font-medium leading-relaxed">
                {t.modelPredictsText}
                <span className={cn("font-bold", risk.text)}>{getRiskCategoryTranslated(result.risk_category)}</span>
                {t.likelihoodText}
              </p>
              {result.model_source && (
                <div className="flex items-center gap-1.5 justify-center sm:justify-start rtl:sm:justify-end text-[10px] font-bold text-slate-400 mt-2 uppercase tracking-wider">
                  <span className={cn(
                    "w-2 h-2 rounded-full animate-pulse",
                    result.model_source.includes("Backup") || result.model_source.includes("emulator") ? "bg-amber-400" : "bg-emerald-500"
                  )}></span>
                  <span>{t.engineLabel}: <span className="text-slate-500 font-extrabold">{getEngineLabel(result.model_source)}</span></span>
                </div>
              )}
            </div>
            <button 
              onClick={downloadPDF}
              disabled={downloading}
              className="w-full bg-slate-50 hover:bg-slate-100 border border-slate-200 py-2.5 md:py-3 rounded-xl text-[10px] md:text-xs font-bold flex items-center justify-center gap-2 transition-all active:scale-95 disabled:opacity-50"
            >
              {downloading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4 text-indigo-600" />}
              {t.generatePdf}
            </button>

            <div className="flex gap-2 w-full pt-2">
              <a 
                href={`mailto:?subject=${encodeURIComponent(`AO Predicted Report: ${result.inputs?.identifier || result.session_id.slice(0, 8)}`)}&body=${encodeURIComponent(`Automated screening completed.
                
Summary:
- Patient ID: ${result.inputs?.identifier || 'Not provided'}
- Result: ${result.prediction}
- Risk Level: ${result.risk_category} (${(result.probability_obstruction * 100).toFixed(1)}%)

Access the clinical tool at: ${window.location.origin}`)}`}
                className="flex-1 bg-slate-50 hover:bg-slate-100 border border-slate-200 py-2.5 rounded-xl text-[10px] md:text-xs font-bold flex items-center justify-center gap-2 transition-all hover:shadow-sm"
              >
                <Mail className="w-3.5 h-3.5 text-indigo-500" />
                {t.emailBtn}
              </a>
              <a 
                href={`https://wa.me/?text=${encodeURIComponent(`*AO Predicted Clinical Summary*
Patient ID: ${result.inputs?.identifier || 'N/A'}
Result: *${result.prediction}*
Risk: ${result.risk_category} (${(result.probability_obstruction * 100).toFixed(1)}%)

Tool: ${window.location.origin}`)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="flex-1 bg-slate-50 hover:bg-slate-100 border border-slate-200 py-2.5 rounded-xl text-[10px] md:text-xs font-bold flex items-center justify-center gap-2 transition-all hover:shadow-sm"
              >
                <MessageCircle className="w-3.5 h-3.5 text-emerald-500" />
                {t.whatsappBtn}
              </a>
            </div>
          </div>
        </div>
      </section>

      {/* Z-Scores Bento Box */}
      <section className="md:col-span-6 bg-white rounded-3xl border border-slate-200 shadow-sm p-4 md:p-6">
        <h3 className="text-[10px] md:text-xs font-bold text-slate-400 uppercase tracking-widest mb-4 md:mb-6">{t.zScoresTitle}</h3>
        <div className="space-y-4 md:space-y-5">
          <BentoZScoreRow label="FEV1" value={result.z_scores.fev1_z} language={language} />
          <BentoZScoreRow label="FEV1/FVC" value={result.z_scores.fev1fvc_z} important language={language} />
          <BentoZScoreRow label="FEF2575" value={result.z_scores.fef2575_z} language={language} />
        </div>
      </section>

      {/* Clinical Action Plan Bento Box */}
      <section className="md:col-span-12 bg-indigo-50 rounded-3xl p-6 md:p-8 border border-indigo-100">
        <h3 className="text-[10px] md:text-xs font-bold text-indigo-400 uppercase tracking-widest mb-4">{t.nextStepsTitle}</h3>
        <ul className="space-y-3 md:space-y-4">
          {risk.actions.map((act, i) => (
            <li key={i} className="flex gap-3 md:gap-4 text-xs md:text-sm font-semibold text-slate-700 items-start rtl:text-right">
              <span className="w-5 h-5 md:w-6 md:h-6 bg-indigo-200 text-indigo-700 rounded-full flex items-center justify-center text-[9px] md:text-[10px] shrink-0 mt-0.5">{i+1}</span>
              <span className="leading-relaxed">{act}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function BentoZScoreRow({ label, value, important = false, language = "en" }: any) {
  const isAbnormal = value < -1.645;
  return (
    <div className="flex items-center gap-4">
      <div className={cn(
        "text-[10px] font-mono w-16 text-right rtl:text-left uppercase font-bold",
        important ? "text-indigo-500" : "text-slate-400"
      )}>{label}</div>
      <div className="flex-grow h-7 bg-slate-50 border border-slate-100 rounded-lg relative flex items-center px-1">
        <div 
          className={cn(
            "h-5 rounded-md transition-all",
            isAbnormal ? "bg-red-500 shadow-[0_0_8px_rgba(239,68,68,0.3)]" : "bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.3)]"
          )} 
          style={{ width: `${Math.min(30, Math.max(5, Math.abs(value) * 10))}%`, [language === "ar" ? "marginRight" : "marginLeft"]: value < 0 ? '0' : '50%' }} 
        />
        <span className={cn(
          "absolute right-2 rtl:left-2 rtl:right-auto text-[10px] font-black",
          isAbnormal ? "text-red-600" : "text-slate-700"
        )}>{value.toFixed(2)}</span>
      </div>
    </div>
  );
}
