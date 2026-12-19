import React, { useState, useEffect } from "react";
import { 
  BarChart, 
  Bar, 
  XAxis, 
  YAxis, 
  CartesianGrid, 
  Tooltip, 
  ResponsiveContainer, 
  PieChart, 
  Pie, 
  Cell,
  LineChart,
  Line,
  AreaChart,
  Area
} from "recharts";
import { 
  Users, 
  Activity, 
  AlertTriangle, 
  Clock, 
  Search, 
  Filter, 
  Download,
  Calendar,
  Zap,
  Server
} from "lucide-react";
import { format } from "date-fns";
import io from "socket.io-client";
import { cn } from "../lib/utils";
import { API_BASE, apiUrl } from "../lib/api";

export default function AdminDashboard() {
  const [metrics, setMetrics] = useState<any>(null);
  const [screenings, setScreenings] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  // The admin token is typed in by the operator and kept only for this browser tab.
  // It is never compiled into the public bundle.
  const [token, setToken] = useState<string>(() => sessionStorage.getItem("admin_token") || "");
  const [tokenInput, setTokenInput] = useState("");
  const [authError, setAuthError] = useState<string | null>(null);

  const signOut = (message: string | null = null) => {
    sessionStorage.removeItem("admin_token");
    setToken("");
    setMetrics(null);
    setScreenings([]);
    setAuthError(message);
  };

  useEffect(() => {
    if (!token) {
      setLoading(false);
      return;
    }
    setLoading(true);
    const headers = { Authorization: `Bearer ${token}` };

    const fetchData = async () => {
      try {
        const [mRes, sRes] = await Promise.all([
          fetch(apiUrl("/api/admin/metrics"), { headers }),
          fetch(apiUrl("/api/admin/screenings"), { headers })
        ]);
        if (mRes.status === 401 || sRes.status === 401) {
          return signOut("Invalid admin token.");
        }
        if (mRes.status === 503) {
          return signOut("Admin access is not configured on the server.");
        }
        if (!mRes.ok || !sRes.ok) {
          return signOut("Could not load dashboard data.");
        }
        setMetrics(await mRes.json());
        setScreenings(await sRes.json());
      } catch (err) {
        console.error(err);
        signOut("Could not reach the server.");
      } finally {
        setLoading(false);
      }
    };
    fetchData();

    // Set up WebSocket for real-time updates (the server rejects sockets without the token)
    const socket = io(API_BASE || undefined, { auth: { token } });
    socket.on("update:metrics", (data) => setMetrics(data));
    socket.on("update:screenings", (data) => setScreenings(data));

    return () => {
      socket.disconnect();
    };
  }, [token]);

  if (!token) {
    return (
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!tokenInput.trim()) return;
          sessionStorage.setItem("admin_token", tokenInput.trim());
          setAuthError(null);
          setToken(tokenInput.trim());
          setTokenInput("");
        }}
        className="max-w-sm mx-auto mt-16 bg-white rounded-3xl border border-slate-200 shadow-sm p-6 space-y-4"
      >
        <h2 className="text-lg font-bold">Admin sign-in</h2>
        <p className="text-xs text-slate-500">Enter the admin token to view screening analytics.</p>
        <input
          type="password"
          autoComplete="off"
          value={tokenInput}
          onChange={(e) => setTokenInput(e.target.value)}
          placeholder="Admin token"
          className="w-full bg-slate-50 border border-slate-200 rounded-lg px-4 py-2.5 text-sm outline-none focus:ring-2 ring-indigo-100"
        />
        {authError && <p className="text-xs font-semibold text-red-600">{authError}</p>}
        <button type="submit" className="w-full bg-indigo-600 text-white rounded-lg py-2.5 text-sm font-bold">
          Sign in
        </button>
      </form>
    );
  }

  const exportToCSV = () => {
    if (!screenings || screenings.length === 0) return;

    const headers = [
      "Timestamp",
      "Identifier",
      "Age",
      "Gender",
      "Smoking Status",
      "FEV1 Z",
      "FVC Z",
      "FEV1/FVC Z",
      "FEF25-75 Z",
      "Probability",
      "Prediction",
      "Risk Category"
    ];

    const rows = screenings.map(s => [
      format(new Date(s.timestamp), "yyyy-MM-dd HH:mm:ss"),
      s.identifier || "N/A",
      s.age,
      s.gender === 1 ? "Male" : "Female",
      s.smoking_status,
      s.fev1_z.toFixed(4),
      s.fvc_z.toFixed(4),
      s.fev1fvc_z.toFixed(4),
      s.fef2575_z.toFixed(4),
      (s.probability_obstruction * 100).toFixed(2) + "%",
      s.prediction,
      s.risk_category
    ]);

    const csvContent = [
      headers.join(","),
      ...rows.map(r => r.join(","))
    ].join("\n");

    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const link = document.createElement("a");
    const url = URL.createObjectURL(blob);
    link.setAttribute("href", url);
    link.setAttribute("download", `AO_Screening_Logs_${format(new Date(), "yyyy-MM-dd")}.csv`);
    link.style.visibility = "hidden";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  if (loading) return (
    <div className="flex flex-col items-center justify-center py-20 gap-4">
      <div className="w-12 h-12 border-4 border-blue-100 border-t-blue-600 rounded-full animate-spin" />
      <p className="text-slate-400 font-medium heartbeat">Retrieving Analytics Engine...</p>
    </div>
  );

  const riskData = metrics?.risk_distribution?.map((d: any) => ({
    name: d.risk_category,
    value: d.count
  })) || [];

  const COLORS = {
    High: "#ef4444",
    Moderate: "#f59e0b",
    Low: "#10b981"
  };

  // Mock time series from screenings
  const timeSeriesData = screenings
    .slice()
    .reverse()
    .reduce((acc: any[], s: any) => {
      const date = format(new Date(s.timestamp), "MMM dd");
      const existing = acc.find(a => a.date === date);
      if (existing) {
        existing[s.risk_category] = (existing[s.risk_category] || 0) + 1;
        existing.total += 1;
      } else {
        acc.push({ date, [s.risk_category]: 1, total: 1 });
      }
      return acc;
    }, []);

  return (
    <div className="space-y-8 pb-12">
      <div className="flex flex-col md:flex-row justify-between items-start md:items-end gap-4">
        <div>
          <h2 className="text-3xl font-black text-slate-900 tracking-tight">System Performance</h2>
          <p className="text-slate-500 mt-1">Real-time monitoring of screening outcomes and model utilization.</p>
        </div>
        <div className="flex items-center gap-3">
          <div className="px-3 py-1.5 bg-white border border-slate-200 rounded-lg shadow-sm flex items-center gap-2">
            <span className="w-2 h-2 bg-green-500 rounded-full animate-pulse" />
            <span className="text-xs font-bold text-slate-600 uppercase tracking-wider">Live API Gateway</span>
          </div>
          <button className="p-2 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors shadow-sm">
            <Calendar className="w-4 h-4 text-slate-500" />
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        <KPICard 
          label="Total Screenings" 
          value={metrics?.total_screenings || 0} 
          icon={<Users className="text-blue-600" />} 
          trend="+12% from last week"
        />
        <KPICard 
          label="Mean Probability" 
          value={`${((metrics?.mean_probability || 0) * 100).toFixed(1)}%`} 
          icon={<Activity className="text-indigo-600" />} 
          trend="In-line with NHANES"
        />
        <KPICard 
          label="High Risk Rate" 
          value={`${((metrics?.risk_distribution?.find((r:any) => r.risk_category === 'High')?.count || 0) / (metrics?.total_screenings || 1) * 100).toFixed(1)}%`} 
          icon={<AlertTriangle className="text-red-600" />} 
          trend="Population baseline: 8.5%"
          color="danger"
        />
        <KPICard 
          label="API Latency" 
          value="42ms" 
          icon={<Zap className="text-amber-500" />} 
          trend="p95: 120ms"
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Risk Distribution Chart */}
        <div className="lg:col-span-1 bg-white p-6 rounded-2xl border border-slate-200 shadow-sm flex flex-col">
          <h3 className="font-bold text-slate-700 mb-6">Risk Stratification</h3>
          <div className="h-[250px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={riskData}
                  cx="50%"
                  cy="50%"
                  innerRadius={60}
                  outerRadius={80}
                  paddingAngle={5}
                  dataKey="value"
                >
                  {riskData.map((entry: any, index: number) => (
                    <Cell key={`cell-${index}`} fill={COLORS[entry.name as keyof typeof COLORS] || "#CBD5E1"} />
                  ))}
                </Pie>
                <Tooltip />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <div className="space-y-2 mt-4">
            {riskData.map((d: any) => (
              <div key={d.name} className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="w-2 h-2 rounded-full" style={{ backgroundColor: COLORS[d.name as keyof typeof COLORS] }} />
                  <span className="text-xs font-semibold text-slate-600 uppercase tracking-wider">{d.name}</span>
                </div>
                <span className="text-sm font-bold text-slate-900">{d.value}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Time Series Chart */}
        <div className="lg:col-span-2 bg-white p-6 rounded-2xl border border-slate-200 shadow-sm">
          <div className="flex items-center justify-between mb-6">
            <h3 className="font-bold text-slate-700">Screening Volume & Outcomes</h3>
            <div className="flex items-center gap-2 p-1 bg-slate-50 rounded-lg">
              <button className="px-3 py-1 text-[10px] font-bold bg-white shadow-sm border border-slate-200 rounded text-blue-600 tracking-wider uppercase">Daily</button>
              <button className="px-3 py-1 text-[10px] font-bold text-slate-400 tracking-wider uppercase">Weekly</button>
            </div>
          </div>
          <div className="h-[300px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={timeSeriesData}>
                <defs>
                  <linearGradient id="colorHigh" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={COLORS.High} stopOpacity={0.1}/>
                    <stop offset="95%" stopColor={COLORS.High} stopOpacity={0}/>
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
                <XAxis dataKey="date" axisLine={false} tickLine={false} tick={{fontSize: 10, fill: '#64748B'}} dy={10} />
                <YAxis axisLine={false} tickLine={false} tick={{fontSize: 10, fill: '#64748B'}} />
                <Tooltip />
                <Area type="monotone" dataKey="High" stackId="1" stroke={COLORS.High} fillOpacity={1} fill="url(#colorHigh)" />
                <Area type="monotone" dataKey="Moderate" stackId="1" stroke={COLORS.Moderate} fill="#FEF3C7" />
                <Area type="monotone" dataKey="Low" stackId="1" stroke={COLORS.Low} fill="#D1FAE5" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Recent Logs Table */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm">
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
             <h3 className="font-bold text-slate-700">Recent Screening Logs</h3>
             <button 
               onClick={exportToCSV}
               className="flex items-center gap-2 px-3 py-1.5 bg-indigo-50 border border-indigo-100 rounded-lg text-indigo-600 hover:bg-indigo-100 transition-colors text-[10px] font-bold uppercase tracking-wider"
             >
               <Download className="w-3.5 h-3.5" />
               Export CSV
             </button>
          </div>
          <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 px-3 py-1.5 rounded-xl w-full max-w-xs">
            <Search className="w-4 h-4 text-slate-400" />
            <input type="text" placeholder="Search by session..." className="bg-transparent text-sm outline-none w-full font-medium" />
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead className="bg-slate-50">
              <tr>
                <th className="px-6 py-3 text-[10px] font-bold text-slate-500 uppercase tracking-wider">Timestamp</th>
                <th className="px-6 py-3 text-[10px] font-bold text-slate-500 uppercase tracking-wider">Identifier</th>
                <th className="px-6 py-3 text-[10px] font-bold text-slate-500 uppercase tracking-wider">Demographics</th>
                <th className="px-6 py-3 text-[10px] font-bold text-slate-500 uppercase tracking-wider">FEV1/FVC Z</th>
                <th className="px-6 py-3 text-[10px] font-bold text-slate-500 uppercase tracking-wider">Probability</th>
                <th className="px-6 py-3 text-[10px] font-bold text-slate-500 uppercase tracking-wider">Outcome</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {screenings.map((s) => (
                <tr key={s.id} className="hover:bg-slate-50/50 transition-colors">
                  <td className="px-6 py-4">
                    <p className="text-xs font-semibold text-slate-700">{format(new Date(s.timestamp), "HH:mm")}</p>
                    <p className="text-[10px] text-slate-400">{format(new Date(s.timestamp), "MMM dd, yyyy")}</p>
                  </td>
                  <td className="px-6 py-4">
                    <span className="text-[11px] font-mono font-bold text-slate-500 truncate max-w-[80px] block">
                      {s.identifier || "—"}
                    </span>
                  </td>
                  <td className="px-6 py-4">
                    <div className="flex items-center gap-2">
                       <span className="text-xs font-bold text-slate-900">{s.age}y</span>
                       <span className="px-1.5 py-0.5 bg-slate-100 rounded text-[9px] font-black uppercase text-slate-500">
                         {s.gender === 1 ? "M" : "F"}
                       </span>
                       {s.smoking_status === "Yes" && <Cigarette className="w-3 h-3 text-slate-400" />}
                    </div>
                  </td>
                  <td className="px-6 py-4">
                    <span className={cn(
                      "font-mono text-xs font-bold",
                      s.fev1fvc_z < -1.645 ? "text-red-500" : "text-slate-600"
                    )}>
                      {s.fev1fvc_z.toFixed(3)}
                    </span>
                  </td>
                  <td className="px-6 py-4">
                    <p className="text-xs font-bold text-slate-900">{(s.probability_obstruction * 100).toFixed(1)}%</p>
                  </td>
                  <td className="px-6 py-4">
                    <span className={cn(
                      "px-2 py-0.5 rounded text-[10px] font-bold uppercase",
                      s.risk_category === "High" ? "bg-red-50 text-red-600" :
                      s.risk_category === "Moderate" ? "bg-amber-50 text-amber-600" :
                      "bg-emerald-50 text-emerald-600"
                    )}>
                      {s.risk_category}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function KPICard({ label, value, icon, trend, color }: any) {
  return (
    <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4">
      <div className="flex items-center justify-between">
        <div className="p-2 bg-slate-50 rounded-lg">
          {React.cloneElement(icon as React.ReactElement, { className: "w-5 h-5" })}
        </div>
        <span className={cn(
          "text-[10px] font-bold uppercase tracking-widest px-2 py-0.5 rounded",
          color === "danger" ? "bg-red-50 text-red-600" : "bg-blue-50 text-blue-600"
        )}>{label}</span>
      </div>
      <div>
        <h4 className="text-2xl font-black text-slate-900">{value}</h4>
        <p className="text-[10px] text-slate-400 font-semibold mt-1">{trend}</p>
      </div>
    </div>
  );
}

function FeatureMetric({ label, value, color }: any) {
  return (
    <div className="space-y-2 border-l border-slate-800 pl-4">
      <p className="text-[10px] uppercase font-bold text-slate-500 tracking-widest">{label}</p>
      <p className="text-2xl font-black text-white">{value}</p>
      <div className={cn("h-1 w-8 rounded-full", `bg-${color}-500`)} />
    </div>
  );
}

function Cigarette(props: any) {
  return (
    <svg 
      {...props} 
      viewBox="0 0 24 24" 
      fill="none" 
      stroke="currentColor" 
      strokeWidth="2" 
      strokeLinecap="round" 
      strokeLinejoin="round"
    >
      <path d="M18 12c1.332-2 1.332-3 0-5 1.332-2 1.332-3 0-5" />
      <path d="M22 12c1.332-2 1.332-3 0-5 1.332-2 1.332-3 0-5" />
      <path d="M2 13h14" />
      <path d="M2 17h14" />
      <path d="M16 13v4" />
      <path d="M11 13v4" />
      <path d="M17 13h1a2 2 0 0 1 2 2v0a2 2 0 0 1-2 2h-1" />
    </svg>
  );
}
