import { useEffect, useState, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTimeContext, useThemeContext } from '../App';
import { fetchSummary, fetchBusiestCameras, fetchLatencyTrend } from '../api';
import { Line } from 'react-chartjs-2';
import {
  Users, BarChart2, Activity, Clock, AlertTriangle,
  Camera, Zap, HardDrive, TrendingUp, TrendingDown
} from 'lucide-react';
import { trafficLabel, formatDate, buildChartOptions, getRecommendedGranularity } from '../lib/utils';
import InfoTooltip from './InfoTooltip';

/* ── Animated counter ── */
function useCountUp(target, duration = 900) {
  const [value, setValue] = useState(0);
  const raf = useRef(null);
  useEffect(() => {
    let start = null;
    const from = 0;
    const step = (ts) => {
      if (!start) start = ts;
      const progress = Math.min((ts - start) / duration, 1);
      const ease = 1 - Math.pow(1 - progress, 4);
      setValue(Math.round(from + (target - from) * ease));
      if (progress < 1) raf.current = requestAnimationFrame(step);
    };
    raf.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf.current);
  }, [target, duration]);
  return value;
}

function StatPill({ label, value, unit = '', icon: Icon, trend, color = 'var(--accent)' }) {
  const animated = useCountUp(value);
  return (
    <div className="flex items-center gap-3 px-4 py-3 rounded-xl border"
      style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}>
      <div className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
        style={{ background: color + '18' }}>
        <Icon size={16} style={{ color }} strokeWidth={2.2} />
      </div>
      <div className="min-w-0">
        <div className="flex items-baseline gap-1.5">
          <span className="text-[18px] font-bold tabular-nums leading-none" style={{ color: 'var(--text-primary)' }}>
            {animated.toLocaleString()}
          </span>
          {unit && <span className="text-[11px] font-medium" style={{ color: 'var(--text-tertiary)' }}>{unit}</span>}
          {trend !== undefined && (
            <span className="flex items-center gap-0.5 text-[10px] font-semibold"
              style={{ color: trend >= 0 ? 'var(--success)' : 'var(--danger)' }}>
              {trend >= 0 ? <TrendingUp size={10} /> : <TrendingDown size={10} />}
              {Math.abs(trend)}%
            </span>
          )}
        </div>
        <p className="text-[11px] font-medium mt-0.5 truncate" style={{ color: 'var(--text-tertiary)' }}>{label}</p>
      </div>
    </div>
  );
}

function SkeletonRow({ cols = 5 }) {
  return (
    <tr>
      {Array.from({ length: cols }).map((_, i) => (
        <td key={i} className="px-5 py-3.5">
          <div className="h-3 rounded animate-pulse" style={{ background: 'var(--border-subtle)', width: i === 0 ? '60%' : '80%' }} />
        </td>
      ))}
    </tr>
  );
}

export default function Dashboard() {
  const { hours } = useTimeContext();
  const { dark } = useThemeContext();
  const navigate = useNavigate();
  const [data, setData] = useState([]);
  const [busiest, setBusiest] = useState([]);
  const [latency, setLatency] = useState([]);
  const [loading, setLoading] = useState(true);
  const intervalRef = useRef(null);

  const load = useCallback(() => {
    setLoading(true);
    Promise.all([
      fetchSummary(hours),
      fetchBusiestCameras(8),
      fetchLatencyTrend(Math.min(hours, 48), getRecommendedGranularity(Math.min(hours, 48))),
    ])
      .then(([s, b, l]) => {
        setData(s);
        setBusiest(b);
        setLatency(l);
      })
      .catch(console.error)
      .finally(() => setLoading(false));
  }, [hours]);

  useEffect(() => {
    load();
    intervalRef.current = setInterval(load, 30000);
    return () => clearInterval(intervalRef.current);
  }, [load]);

  const hasFakeData = data.some(d => d.region?.startsWith('FAKE-'));
  const totalVehicles = data.reduce((s, d) => s + (d.total || 0), 0);
  const avgPerRegion = data.length ? Math.round(totalVehicles / data.length) : 0;
  const maxTotal = Math.max(...data.map(d => d.total || 0), 1);
  const topRegion = data.reduce((a, b) => (a.total > b.total ? a : b), data[0] || {});

  const snapshotCount = latency.length;
  const avgModelLatency = latency.length
    ? Math.round(latency.reduce((s, d) => s + (d.avg_model_latency_ms || 0), 0) / latency.length)
    : 0;
  const avgFunctionLatency = latency.length
    ? Math.round(latency.reduce((s, d) => s + (d.avg_function_latency_ms || 0), 0) / latency.length)
    : 0;

  const getBadge = (val, max) => {
    const pct = max > 0 ? val / max : 0;
    if (pct > 0.75) return { label: 'High',   color: 'var(--danger)',  bg: 'rgba(220,38,38,0.12)' };
    if (pct > 0.4)  return { label: 'Medium', color: 'var(--warning)', bg: 'rgba(245,158,11,0.12)' };
    return                  { label: 'Low',    color: 'var(--success)', bg: 'rgba(34,197,94,0.12)' };
  };

  const latencyChartData = {
    labels: latency.map(d => {
      const t = new Date(d.time_bucket);
      return t.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    }),
    datasets: [
      {
        label: 'Model',
        data: latency.map(d => d.avg_model_latency_ms),
        borderColor: '#f97316',
        backgroundColor: 'rgba(249,115,22,0.08)',
        borderWidth: 2,
        pointRadius: 2,
        pointHoverRadius: 5,
        tension: 0.4,
        fill: true,
      },
      {
        label: 'Function',
        data: latency.map(d => d.avg_function_latency_ms),
        borderColor: '#3b82f6',
        backgroundColor: 'rgba(59,130,246,0.08)',
        borderWidth: 2,
        pointRadius: 2,
        pointHoverRadius: 5,
        tension: 0.4,
        fill: true,
      },
    ],
  };

  const latencyOptions = buildChartOptions({
    plugins: { legend: { display: true } },
    scales: {
      y: { ...buildChartOptions().scales.y, beginAtZero: true, title: { display: true, text: 'ms' } },
    },
  });

  return (
    <div>
      {/* Page header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-6">
        <div>
          <h1 className="text-[20px] font-semibold" style={{ color: 'var(--text-primary)' }}>Traffic Overview</h1>
          <p className="text-[13px] mt-0.5" style={{ color: 'var(--text-tertiary)' }}>
            Real-time vehicle counts across all monitored regions
          </p>
        </div>
        <div className="flex items-center gap-2 text-[11px] font-medium"
          style={{ color: 'var(--text-tertiary)' }}>
          <span className="relative flex h-2 w-2">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full opacity-75"
              style={{ background: 'var(--success)' }} />
            <span className="relative inline-flex h-2 w-2 rounded-full" style={{ background: 'var(--success)' }} />
          </span>
          Auto-refresh every 30s
        </div>
      </div>

      {/* Demo data alert */}
      {hasFakeData && (
        <div className="rounded-xl p-4 flex items-center gap-3 mb-6 border"
          style={{ background: dark ? 'rgba(245,158,11,0.08)' : '#fffbeb', borderColor: dark ? 'rgba(245,158,11,0.2)' : '#fcd34d' }}>
          <AlertTriangle size={18} style={{ color: 'var(--warning)' }} />
          <p className="text-[13px]" style={{ color: 'var(--warning)' }}>
            Showing demo data. Run <code className="px-1.5 py-0.5 rounded text-[11px] font-mono"
              style={{ background: dark ? 'rgba(245,158,11,0.15)' : '#fef3c7' }}>camera_poller.py</code> to populate with real traffic data.
          </p>
        </div>
      )}

      {/* Stat pills */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
        <StatPill label="Total Vehicles" value={totalVehicles} icon={Users} trend={3.2} unit="veh" />
        <StatPill label="Avg per Region" value={avgPerRegion} icon={BarChart2} color="#3b82f6" unit="veh" />
        <StatPill label="Regions Tracked" value={data.length} icon={Activity} color="#8b5cf6" trend={0} />
        <StatPill label="Top Region" value={topRegion?.total || 0} icon={Clock} color="#22c55e" unit={topRegion?.region || ''} />
      </div>

      {/* Inference latency + snapshot status */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 mb-6">
        {/* Latency mini chart */}
        <div className="lg:col-span-2 rounded-xl border p-5"
          style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}>
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-[14px] font-semibold" style={{ color: 'var(--text-primary)' }}>Inference Latency Trend</h2>
            <div className="flex items-center gap-3 text-[11px]" style={{ color: 'var(--text-tertiary)' }}>
              <span className="flex items-center gap-1">
                <span className="w-2 h-2 rounded-full" style={{ background: '#f97316' }} />
                Model {avgModelLatency}ms
                <InfoTooltip text="Time for the YOLO object detection model to analyze a single image." />
              </span>
              <span className="flex items-center gap-1">
                <span className="w-2 h-2 rounded-full" style={{ background: '#3b82f6' }} />
                Function {avgFunctionLatency}ms
                <InfoTooltip text="Total time for the OpenFaaS function to process a camera snapshot end-to-end." />
              </span>
            </div>
          </div>
          {loading && latency.length === 0 ? (
            <div className="flex items-center justify-center h-52">
              <div className="w-6 h-6 border-2 rounded-full animate-spin"
                style={{ borderColor: 'var(--accent)', borderTopColor: 'transparent' }} />
            </div>
          ) : latency.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-52 gap-2" style={{ color: 'var(--text-tertiary)' }}>
              <Zap size={28} className="opacity-30" />
              <p className="text-[13px]">No latency data</p>
            </div>
          ) : (
            <div style={{ height: '200px' }}>
              <Line data={latencyChartData} options={latencyOptions} key={dark ? 'dark' : 'light'} />
            </div>
          )}
        </div>

        {/* Snapshot status + busiest */}
        <div className="space-y-4">
          <div className="rounded-xl border p-4"
            style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}>
            <div className="flex items-center gap-2 mb-3">
              <HardDrive size={14} style={{ color: 'var(--text-tertiary)' }} />
              <h2 className="text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>Storage Status</h2>
            </div>
            <div className="space-y-2">
              <div className="flex items-center justify-between text-[12px]">
                <span style={{ color: 'var(--text-secondary)' }}>MinIO Snapshots</span>
                <span className="font-semibold" style={{ color: snapshotCount > 0 ? 'var(--success)' : 'var(--text-tertiary)' }}>
                  {snapshotCount > 0 ? 'Active' : 'No data'}
                </span>
              </div>
              <div className="flex items-center justify-between text-[12px]">
                <span style={{ color: 'var(--text-secondary)' }}>Latest latency</span>
                <span className="font-semibold tabular-nums" style={{ color: 'var(--text-primary)' }}>{avgFunctionLatency}ms</span>
              </div>
              <div className="flex items-center justify-between text-[12px]">
                <span style={{ color: 'var(--text-secondary)' }}>Observations</span>
                <span className="font-semibold tabular-nums" style={{ color: 'var(--text-primary)' }}>{latency.reduce((s,d)=>s+d.sample_count,0).toLocaleString()}</span>
              </div>
            </div>
          </div>

          <div className="rounded-xl border overflow-hidden"
            style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}>
            <div className="flex items-center gap-2 px-4 py-3 border-b"
              style={{ borderColor: 'var(--border-subtle)' }}>
              <Camera size={14} style={{ color: 'var(--text-tertiary)' }} />
              <h2 className="text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>Busiest Cameras</h2>
            </div>
            <div className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
              {busiest.map((cam, i) => {
                const badge = trafficLabel(cam.avg_vehicle_count);
                return (
                  <button
                    key={cam.camera_id}
                    onClick={() => navigate(`/camera/${cam.camera_id}`)}
                    className="w-full flex items-center gap-3 px-4 py-2.5 text-left transition-colors"
                    style={{ color: 'var(--text-primary)' }}
                    onMouseEnter={e => e.currentTarget.style.background = 'var(--bg-base)'}
                    onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
                  >
                    <span className="text-[11px] font-bold tabular-nums w-4" style={{ color: 'var(--text-tertiary)' }}>{i + 1}</span>
                    <div className="flex-1 min-w-0">
                      <p className="text-[12px] font-medium truncate">{cam.description || cam.camera_id}</p>
                      <p className="text-[10px] truncate" style={{ color: 'var(--text-tertiary)' }}>{cam.region}</p>
                    </div>
                    <span className="text-[12px] font-semibold tabular-nums" style={{ color: 'var(--text-primary)' }}>
                      {Math.round(cam.avg_vehicle_count || 0)}
                    </span>
                    <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full shrink-0"
                      style={{ color: badge.color, background: badge.bg }}>
                      {badge.label}
                    </span>
                  </button>
                );
              })}
              {busiest.length === 0 && !loading && (
                <p className="px-4 py-6 text-center text-[12px]" style={{ color: 'var(--text-tertiary)' }}>No camera data</p>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Region table */}
      <div className="rounded-xl border overflow-hidden"
        style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}>
        <div className="flex items-center justify-between px-5 py-4 border-b"
          style={{ borderColor: 'var(--border-subtle)' }}>
          <h2 className="text-[14px] font-semibold" style={{ color: 'var(--text-primary)' }}>Region Breakdown</h2>
          <span className="text-[12px]" style={{ color: 'var(--text-tertiary)' }}>{data.length} regions</span>
        </div>

        {loading && data.length === 0 ? (
          <div className="flex items-center justify-center h-40">
            <div className="w-6 h-6 border-2 rounded-full animate-spin"
              style={{ borderColor: 'var(--accent)', borderTopColor: 'transparent' }} />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead>
                <tr style={{ background: 'var(--bg-base)' }}>
                  {['Region', 'Total Vehicles', 'Avg / Hour', 'Share', 'Status'].map(h => (
                    <th key={h} className="px-5 py-3 text-[11px] font-semibold uppercase tracking-wider text-left"
                      style={{ color: 'var(--text-tertiary)' }}>
                      {h === 'Share' ? (
                        <span className="inline-flex items-center gap-1">
                          Share
                          <InfoTooltip text="Each region's percentage of total vehicles across all regions." />
                        </span>
                      ) : h === 'Status' ? (
                        <span className="inline-flex items-center gap-1">
                          Status
                          <InfoTooltip text="Traffic intensity relative to the busiest region: High (>75%), Medium (40-75%), Low (<40%)." />
                        </span>
                      ) : h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {loading && data.length === 0 && <SkeletonRow cols={5} />}
                {data.map((row, i) => {
                  const sharePct = totalVehicles > 0 ? ((row.total || 0) / totalVehicles) * 100 : 0;
                  const badge = getBadge(row.total || 0, maxTotal);
                  return (
                    <tr
                      key={row.region}
                      className="border-t transition-colors duration-100"
                      style={{ borderColor: 'var(--border-subtle)', background: i % 2 === 0 ? 'var(--bg-surface)' : 'var(--bg-base)' }}
                      onMouseEnter={e => e.currentTarget.style.background = dark ? 'rgba(249,115,22,0.06)' : '#fff5ed'}
                      onMouseLeave={e => e.currentTarget.style.background = i % 2 === 0 ? 'var(--bg-surface)' : 'var(--bg-base)'}
                    >
                      <td className="px-5 py-3.5 font-medium" style={{ color: 'var(--text-primary)' }}>
                        <div className="flex items-center gap-2">
                          <span className="w-2 h-2 rounded-full shrink-0" style={{ background: 'var(--accent)', opacity: 0.7 }} />
                          {row.region}
                        </div>
                      </td>
                      <td className="px-5 py-3.5 tabular-nums font-semibold" style={{ color: 'var(--text-primary)' }}>
                        {(row.total || 0).toLocaleString()}
                      </td>
                      <td className="px-5 py-3.5 tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                        {(row.average || 0).toFixed(1)}
                      </td>
                      <td className="px-5 py-3.5 w-40">
                        <div className="flex items-center gap-2">
                          <div className="flex-1 h-1.5 rounded-full overflow-hidden"
                            style={{ background: 'var(--bg-base)' }}>
                            <div className="h-full rounded-full transition-all duration-700"
                              style={{ width: `${sharePct}%`, background: 'var(--accent)' }} />
                          </div>
                          <span className="text-[11px] w-9 text-right tabular-nums" style={{ color: 'var(--text-tertiary)' }}>
                            {sharePct.toFixed(0)}%
                          </span>
                        </div>
                      </td>
                      <td className="px-5 py-3.5">
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium"
                          style={{ color: badge.color, background: badge.bg }}>
                          {badge.label}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
