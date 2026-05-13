import { useEffect, useState } from 'react';
import { useTimeContext } from '../App';
import {
  Chart as ChartJS, CategoryScale, LinearScale, PointElement,
  LineElement, Title, Tooltip, Legend, Filler
} from 'chart.js';
import { Line } from 'react-chartjs-2';
import { fetchTrends, fetchSummary } from '../api';
import { TrendingUp } from 'lucide-react';
import { buildChartOptions, getRecommendedGranularity } from '../lib/utils';

ChartJS.register(
  CategoryScale, LinearScale, PointElement,
  LineElement, Title, Tooltip, Legend, Filler
);

const PALETTE = [
  '#f97316','#3b82f6','#22c55e','#8b5cf6',
  '#ec4899','#14b8a6','#f59e0b','#64748b',
];

export default function RegionChart() {
  const { hours } = useTimeContext();
  const [trends,  setTrends]  = useState([]);
  const [regions, setRegions] = useState([]);
  const [region,  setRegion]  = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchSummary(24).then(data => setRegions(data.map(d => d.region)));
  }, []);

  const granularity = getRecommendedGranularity(hours);

  useEffect(() => {
    setLoading(true);
    fetchTrends(region, hours, granularity)
      .then(data => setTrends(data))
      .catch(console.error)
      .finally(() => setLoading(false));
  }, [region, hours, granularity]);

  const allRegions = [...new Set(trends.map(d => d.region))];
  const hours_list = [...new Set(trends.map(d => d.hour))].sort();

  const datasets = allRegions.map((r, i) => {
    const color = PALETTE[i % PALETTE.length];
    const pts   = hours_list.map(h => {
      const found = trends.find(d => d.region === r && d.hour === h);
      return found ? found.total_vehicle_count : null;
    });
    return {
      label: r,
      data: pts,
      borderColor: color,
      backgroundColor: color + '12',
      borderWidth: 2,
      pointRadius: 3,
      pointHoverRadius: 5,
      pointBackgroundColor: color,
      pointBorderColor: 'var(--bg-surface)',
      pointBorderWidth: 1.5,
      fill: allRegions.length === 1,
      tension: 0.4,
      spanGaps: true,
    };
  });

  const chartData = {
    labels: hours_list.map(h => {
      const d = new Date(h);
      return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    }),
    datasets,
  };

  const options = buildChartOptions({
    plugins: {
      legend: { display: true, position: 'top', align: 'end' },
      tooltip: {
        callbacks: {
          label: ctx => ` ${ctx.dataset.label}: ${ctx.parsed.y?.toLocaleString() ?? '—'} vehicles`,
        },
      },
    },
  });

  const totalForPeriod = trends.reduce((s, d) => s + (d.total_vehicle_count || 0), 0);
  const peakRow = trends.reduce((a, b) => (a.total_vehicle_count > b.total_vehicle_count ? a : b), trends[0] || {});

  return (
    <div>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
        <div>
          <h1 className="text-[20px] font-semibold" style={{ color: 'var(--text-primary)' }}>Traffic Trends</h1>
          <p className="text-[13px] mt-0.5" style={{ color: 'var(--text-tertiary)' }}>
            {granularity === '5min' ? '5-minute' : granularity === '15min' ? '15-minute' : granularity === '30min' ? '30-minute' : 'Hourly'} vehicle counts by region
          </p>
        </div>
      </div>

      <div className="flex flex-wrap gap-3 mb-5">
        <select
          value={region}
          onChange={e => setRegion(e.target.value)}
          className="text-[13px] rounded-lg border px-3 py-2 focus:outline-none focus:ring-2 focus:ring-orange-500/20"
          style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
        >
          <option value="">All regions</option>
          {regions.map(r => (
            <option key={r} value={r}>{r}</option>
          ))}
        </select>
      </div>

      {/* Summary pills */}
      <div className="flex flex-wrap gap-3 mb-5">
        {[
          { label: 'Total vehicles',   value: totalForPeriod.toLocaleString(), color: '#f97316' },
          { label: 'Peak hour count',  value: (peakRow?.total_vehicle_count || 0).toLocaleString(), color: '#3b82f6' },
          { label: 'Regions charted',  value: allRegions.length, color: '#22c55e' },
        ].map(({ label, value, color }) => (
          <div key={label}
               className="flex items-center gap-3 rounded-lg border px-4 py-2.5 text-[12px]"
               style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}>
            <span className="w-2 h-2 rounded-full" style={{ background: color }} />
            <span style={{ color: 'var(--text-tertiary)' }}>{label}</span>
            <span className="text-[14px] font-semibold tabular-nums" style={{ color: 'var(--text-primary)' }}>{value}</span>
          </div>
        ))}
      </div>

      {/* Chart card */}
      <div className="rounded-xl border p-5"
        style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}>
        {loading ? (
          <div className="flex items-center justify-center h-72">
            <div className="w-6 h-6 border-2 rounded-full animate-spin"
              style={{ borderColor: 'var(--accent)', borderTopColor: 'transparent' }} />
          </div>
        ) : trends.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-72 gap-2" style={{ color: 'var(--text-tertiary)' }}>
            <TrendingUp size={32} className="opacity-30" />
            <p className="text-[14px]">No trend data available</p>
          </div>
        ) : (
          <div style={{ height: '360px' }}>
            <Line data={chartData} options={options} />
          </div>
        )}
      </div>
    </div>
  );
}
