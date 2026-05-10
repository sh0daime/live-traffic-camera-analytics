import { useEffect, useState, useRef } from 'react';
import { fetchSummary } from '../api';
import {
  TrendingUp, TrendingDown, Users, Activity, Clock, BarChart2, AlertTriangle
} from 'lucide-react';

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

function StatCard({ label, value, unit = '', icon: Icon, trend, color = '#f97316', sub }) {
  const animated = useCountUp(value);
  return (
    <div className="bg-white rounded-xl border border-[#e8eaed] p-5
                    hover:shadow-md hover:-translate-y-0.5 transition-all duration-200 cursor-default">
      <div className="flex items-start justify-between mb-4">
        <div
          className="w-9 h-9 rounded-lg flex items-center justify-center"
          style={{ background: color + '18' }}
        >
          <Icon size={17} style={{ color }} strokeWidth={2.2} />
        </div>
        {trend !== undefined && (
          <span className={[
            'flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full',
            trend >= 0
              ? 'bg-[#f0fdf4] text-[#15803d]'
              : 'bg-[#fef2f2] text-[#dc2626]',
          ].join(' ')}>
            {trend >= 0 ? <TrendingUp size={11} /> : <TrendingDown size={11} />}
            {Math.abs(trend)}%
          </span>
        )}
      </div>
      <p className="text-[28px] font-bold text-[#1a1a2e] leading-none tabular-nums">
        {animated.toLocaleString()}
        {unit && <span className="text-[15px] font-medium text-[#9ca3af] ml-1">{unit}</span>}
      </p>
      <p className="mt-1.5 text-[13px] text-[#6b7280] font-medium">{label}</p>
      {sub && <p className="mt-0.5 text-[11px] text-[#9ca3af]">{sub}</p>}
    </div>
  );
}

function getBadge(val, max) {
  const pct = max > 0 ? val / max : 0;
  if (pct > 0.75) return { label: 'High',   cls: 'bg-[#fef2f2] text-[#dc2626]' };
  if (pct > 0.4)  return { label: 'Medium', cls: 'bg-[#fffbeb] text-[#d97706]' };
  return                  { label: 'Low',    cls: 'bg-[#f0fdf4] text-[#15803d]' };
}

export default function Dashboard() {
  const [data, setData]       = useState([]);
  const [hours, setHours]     = useState(24);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    fetchSummary(hours)
      .then(data => setData(data))
      .catch(console.error)
      .finally(() => setLoading(false));
  }, [hours]);

  const hasFakeData = data.some(d => d.region?.startsWith('FAKE-'));

  const totalVehicles = data.reduce((s, d) => s + (d.total || 0), 0);
  const avgPerRegion  = data.length ? Math.round(totalVehicles / data.length) : 0;
  const maxTotal      = Math.max(...data.map(d => d.total || 0), 1);
  const topRegion     = data.reduce((a, b) => (a.total > b.total ? a : b), data[0] || {});

  const HOURS_OPT = [6, 12, 24, 48];

  return (
    <div>
      {/* Page header */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-[20px] font-semibold text-[#1a1a2e]">Traffic Overview</h1>
          <p className="text-[13px] text-[#9ca3af] mt-0.5">
            Real-time vehicle counts across all monitored regions
          </p>
        </div>
        {/* Time range selector */}
        <div className="flex items-center gap-1 bg-white border border-[#e8eaed] rounded-lg p-1">
          {HOURS_OPT.map(h => (
            <button
              key={h}
              onClick={() => setHours(h)}
              className={[
                'px-3 py-1.5 text-[12px] font-medium rounded-md transition-all duration-150',
                hours === h
                  ? 'bg-[#f97316] text-white shadow-sm'
                  : 'text-[#6b7280] hover:text-[#1a1a2e] hover:bg-[#f9fafb]',
              ].join(' ')}
            >
              {h}h
            </button>
          ))}
        </div>
      </div>

      {/* Demo data alert */}
      {hasFakeData && (
        <div className="bg-[#fffbeb] border border-[#fcd34d] rounded-xl p-4 flex items-center gap-3 mb-6">
          <AlertTriangle size={18} className="text-[#d97706]" />
          <p className="text-[13px] text-[#b45309]">
            Showing demo data. Run <code className="bg-[#fef3c7] px-1.5 py-0.5 rounded text-[#92400e]">camera_poller.py</code> to populate with real traffic data.
          </p>
        </div>
      )}

      {/* Stat cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <StatCard
          label="Total Vehicles"
          value={totalVehicles}
          icon={Users}
          trend={3.2}
          sub={`Last ${hours}h`}
        />
        <StatCard
          label="Avg per Region"
          value={avgPerRegion}
          icon={BarChart2}
          color="#3b82f6"
          sub="vehicles"
        />
        <StatCard
          label="Regions Tracked"
          value={data.length}
          icon={Activity}
          color="#8b5cf6"
          trend={0}
        />
        <StatCard
          label="Top Region"
          value={topRegion?.total || 0}
          icon={Clock}
          color="#22c55e"
          sub={topRegion?.region || '—'}
        />
      </div>

      {/* Table */}
      <div className="bg-white rounded-xl border border-[#e8eaed] overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#e8eaed]">
          <h2 className="text-[14px] font-semibold text-[#1a1a2e]">Region Breakdown</h2>
          <span className="text-[12px] text-[#9ca3af]">{data.length} regions</span>
        </div>

        {loading ? (
          <div className="flex items-center justify-center h-40">
            <div className="w-6 h-6 border-2 border-[#f97316] border-t-transparent rounded-full animate-spin" />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead>
                <tr className="bg-[#f9fafb] text-left">
                  {['Region', 'Total Vehicles', 'Avg / Hour', 'Share', 'Status'].map(h => (
                    <th key={h} className="px-5 py-3 text-[11px] font-semibold uppercase tracking-wider text-[#9ca3af]">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.map((row, i) => {
                  const pct   = maxTotal > 0 ? ((row.total || 0) / maxTotal) * 100 : 0;
                  const badge = getBadge(row.total || 0, maxTotal);
                  return (
                    <tr
                      key={row.region}
                      className={[
                        'border-t border-[#f3f4f6] transition-colors duration-100',
                        i % 2 === 0 ? 'bg-white' : 'bg-[#fafafa]',
                        'hover:bg-[#fff5ed]',
                      ].join(' ')}
                    >
                      <td className="px-5 py-3.5 font-medium text-[#1a1a2e]">
                        <div className="flex items-center gap-2">
                          <span className="w-2 h-2 rounded-full bg-[#f97316] opacity-70" />
                          {row.region}
                        </div>
                      </td>
                      <td className="px-5 py-3.5 tabular-nums font-semibold text-[#1a1a2e]">
                        {(row.total || 0).toLocaleString()}
                      </td>
                      <td className="px-5 py-3.5 text-[#6b7280] tabular-nums">
                        {(row.average || 0).toFixed(1)}
                      </td>
                      <td className="px-5 py-3.5 w-40">
                        <div className="flex items-center gap-2">
                          <div className="flex-1 h-1.5 bg-[#f3f4f6] rounded-full overflow-hidden">
                            <div
                              className="h-full rounded-full bg-[#f97316] transition-all duration-700"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          <span className="text-[11px] text-[#9ca3af] w-9 text-right tabular-nums">
                            {pct.toFixed(0)}%
                          </span>
                        </div>
                      </td>
                      <td className="px-5 py-3.5">
                        <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium ${badge.cls}`}>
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
