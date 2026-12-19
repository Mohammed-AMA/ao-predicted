import React, { useState, useEffect } from "react";
import { HashRouter as Router, Routes, Route, NavLink, useLocation, useNavigate } from "react-router-dom";
import { motion, AnimatePresence } from "motion/react";
import { 
  Stethoscope, 
  LayoutDashboard, 
  Activity, 
  FileText, 
  AlertCircle, 
  CheckCircle2, 
  Info,
  Download,
  ArrowRight,
  User,
  History,
  ShieldCheck,
  Menu,
  X
} from "lucide-react";
import ScreeningForm from "./components/ScreeningForm";
import ResultsDisplay from "./components/ResultsDisplay";
import AdminDashboard from "./components/AdminDashboard";
import { cn } from "./lib/utils";

const translations = {
  en: {
    title: "AO Predicted",
    ml: "ML",
    subtitle: "AO Predicted Screening Tool",
    modelStatus: "Model Status",
    ensembleActive: "Ensemble Active",
    screeningTool: "Screening Tool",
    analyticsDashboard: "Analytics Dashboard",
    disclaimerStrong: "DISCLAIMER:",
    disclaimerText: " This is a clinical screening aid powered by a stacked ensemble model (AUC 0.91) for resource-limited settings. It is NOT a diagnostic replacement for post-bronchodilator spirometry. Final diagnosis must be confirmed by a licensed clinician per GOLD guidelines.",
    screeningResult: "Screening Result",
    newScreening: "New Screening",
  },
  ar: {
    title: "أداة التنبؤ السريري",
    ml: "ML",
    subtitle: "أداة تصفية وفحص انسداد القصبات",
    modelStatus: "حالة النموذج",
    ensembleActive: "النموذج النشط فعال",
    screeningTool: "أداة الفحص",
    analyticsDashboard: "لوحة تحكم التحليلات",
    disclaimerStrong: "إخلاء مسؤولية:",
    disclaimerText: " هذه أداة فحص وتنبؤ سريرية مدعومة بنموذج متكامل مكدس (AUC 0.91) للبيئات والمنافق الطبية محدودة الموارد. ولا يعتبر هذا بديلاً تشخيصياً لقياس وظائف الرئة بعد موسعات الشعب الهوائية. يجب تأكيد التشخيص النهائي السريري بواسطة طبيب مرخص وفقاً لمبادئ دليل GOLD السريرية.",
    screeningResult: "نتيجة الفحص التنبؤية",
    newScreening: "فحص جديد",
  }
};

interface NavigationProps {
  language: "en" | "ar";
  setLanguage: (lang: "en" | "ar") => void;
}

function Navigation({ language, setLanguage }: NavigationProps) {
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const t = translations[language];

  const navItems = [
    { id: "screening", label: t.screeningTool, icon: Stethoscope, path: "/" },
    { id: "dashboard", label: t.analyticsDashboard, icon: LayoutDashboard, path: "/admin" },
  ];

  return (
    <header className="flex justify-between items-center bg-white p-3 md:p-4 rounded-2xl border border-slate-200 shadow-sm max-w-7xl mx-auto w-full relative">
      <div className="flex items-center gap-2 md:gap-3">
        <div 
          className="w-8 h-8 md:w-10 md:h-10 bg-indigo-600 rounded-lg flex items-center justify-center text-white font-bold text-lg md:text-xl group cursor-pointer" 
          onClick={() => navigate("/")}
        >
          S
        </div>
        <div className="cursor-pointer" onClick={() => navigate("/")}>
          <h1 className="text-base md:text-lg font-bold leading-tight">
            {t.title} <span className="text-indigo-600">{t.ml}</span>
          </h1>
          <p className="text-[10px] md:text-xs text-slate-500 font-medium">{t.subtitle}</p>
        </div>
      </div>

      {/* Desktop Nav */}
      <div className="hidden md:flex items-center gap-4">
        <div className="flex items-center gap-6 mr-6 rtl:mr-0 rtl:ml-6">
          <div className="flex flex-col items-end rtl:items-start">
            <span className="text-[10px] uppercase tracking-wider font-bold text-slate-400">{t.modelStatus}</span>
            <span className="text-xs font-semibold text-emerald-600 flex items-center gap-1">
              <span className="w-2 h-2 bg-emerald-500 rounded-full animate-pulse"></span> {t.ensembleActive}
            </span>
          </div>
        </div>
        
        <div className="flex gap-2 items-center">
          {navItems.map((item) => (
            <NavLink
              key={item.id}
              to={item.path}
              className={({ isActive }) => cn(
                "px-4 py-2 rounded-lg text-sm font-medium transition-all",
                isActive 
                  ? "bg-slate-900 text-white" 
                  : "text-slate-600 hover:bg-slate-200"
              )}
            >
              {item.label}
            </NavLink>
          ))}

          {/* Language Selector */}
          <button
            onClick={() => setLanguage(language === "en" ? "ar" : "en")}
            className="ml-2 rtl:ml-0 rtl:mr-2 px-3 py-1.5 border border-slate-200 hover:bg-slate-50 hover:border-slate-300 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 shadow-sm active:scale-95"
          >
            <span className="text-sm">🌐</span>
            <span>{language === "en" ? "العربية" : "English"}</span>
          </button>
        </div>
      </div>

      {/* Mobile Menu Toggle */}
      <button 
        className="md:hidden p-2 text-slate-600"
        onClick={() => setIsMenuOpen(!isMenuOpen)}
      >
        {isMenuOpen ? <X /> : <Menu />}
      </button>

      {/* Mobile Nav Tray */}
      <AnimatePresence>
        {isMenuOpen && (
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            className="absolute top-[calc(100%+8px)] left-0 right-0 bg-white border border-slate-200 rounded-2xl shadow-xl z-50 md:hidden p-4 flex flex-col gap-3"
          >
            {navItems.map((item) => (
              <NavLink
                key={item.id}
                to={item.path}
                onClick={() => setIsMenuOpen(false)}
                className={({ isActive }) => cn(
                  "flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-bold transition-all",
                  isActive 
                    ? "bg-indigo-600 text-white" 
                    : "text-slate-600 hover:bg-slate-100"
                )}
              >
                <item.icon className="w-4 h-4" />
                {item.label}
              </NavLink>
            ))}

            <div className="border-t border-slate-100 my-1 pt-3">
              <button
                onClick={() => {
                  setLanguage(language === "en" ? "ar" : "en");
                  setIsMenuOpen(false);
                }}
                className="w-full px-4 py-3 bg-slate-50 hover:bg-slate-100 rounded-xl text-xs font-bold transition-all flex items-center justify-between shadow-sm"
              >
                <span className="flex items-center gap-1.5 font-bold text-slate-600">
                  <span>🌐</span>
                  <span>{language === "en" ? "تبديل اللغة للعربية" : "Switch to English"}</span>
                </span>
                <span className="text-[10px] text-indigo-600 font-extrabold">{language === "en" ? "AR" : "EN"}</span>
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  );
}

interface ScreeningViewProps {
  language: "en" | "ar";
}

function ScreeningView({ language }: ScreeningViewProps) {
  const [predictionResult, setPredictionResult] = useState<any>(null);
  const t = translations[language];

  const handlePrediction = (result: any) => {
    setPredictionResult(result);
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -10 }}
      className="flex-grow flex flex-col gap-4"
    >
      {!predictionResult ? (
        <div className="flex justify-center flex-grow">
          <div className="w-full max-w-4xl">
            <ScreeningForm onPredict={handlePrediction} language={language} />
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="flex justify-between items-center mb-2 px-2">
            <h2 className="text-xl font-bold text-slate-800">{t.screeningResult}</h2>
            <button 
              onClick={() => setPredictionResult(null)}
              className="text-sm font-bold text-indigo-600 hover:text-indigo-800 flex items-center gap-1 group"
            >
              <ArrowRight className="w-4 h-4 rotate-180 group-hover:-translate-x-0.5 transition-transform" />
              {t.newScreening}
            </button>
          </div>
          <ResultsDisplay result={predictionResult} language={language} />
        </div>
      )}
    </motion.div>
  );
}

export default function App() {
  const [language, setLanguage] = useState<"en" | "ar">(() => {
    const saved = localStorage.getItem("language");
    return (saved === "ar" || saved === "en") ? saved : "en";
  });

  useEffect(() => {
    localStorage.setItem("language", language);
    // Dynamically toggle body direction and locale identifiers
    document.documentElement.dir = language === "ar" ? "rtl" : "ltr";
    document.documentElement.lang = language;
    document.body.className = language === "ar" ? "dir-rtl font-sans" : "font-sans";
  }, [language]);

  const t = translations[language];

  return (
    <Router>
      <div className="min-h-screen bg-slate-100 font-sans text-slate-900 flex flex-col p-3 md:p-6 gap-3 md:gap-4">
        <Navigation language={language} setLanguage={setLanguage} />

        <main className="max-w-7xl mx-auto w-full flex-grow flex flex-col gap-3 md:gap-4 overflow-hidden">
          <AnimatePresence mode="wait">
            <Routes>
              <Route path="/" element={<ScreeningView language={language} />} />
              <Route path="/admin" element={
                <motion.div
                  initial={{ opacity: 0, scale: 0.98 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.98 }}
                >
                  <AdminDashboard />
                </motion.div>
              } />
            </Routes>
          </AnimatePresence>
        </main>

        {/* Footer Disclaimer Bento Style */}
        <footer className="max-w-7xl mx-auto w-full bg-amber-50 border border-amber-200 p-4 rounded-xl flex items-center gap-4">
          <div className="w-10 h-10 bg-amber-100 text-amber-600 rounded-lg flex items-center justify-center shrink-0">
            <AlertCircle className="w-6 h-6" />
          </div>
          <p className="text-[10px] leading-relaxed text-amber-800 max-w-5xl rtl:text-right">
            <strong>{t.disclaimerStrong}</strong>{t.disclaimerText}
          </p>
        </footer>
      </div>
    </Router>
  );
}
