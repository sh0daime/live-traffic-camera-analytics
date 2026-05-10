import { useEffect, useState } from 'react';
import {
  Chart as ChartJS, CategoryScale, LinearScale, PointElement,
  LineElement, Title, Tooltip, Legend, Filler
} from 'chart.js';
import { Line } from 'react-chartjs-2';
import { fetchTrends, fetchSummary } from '../api';
import { TrendingUp } from 'lucide-react';

ChartJS.register(
  CategoryScale, LinearScale, PointElement,
  LineElement, Title, Tooltip, Legend, Filler
);

const PALETTE = [
  '#f97316','#3b82f6','#22c55e','#8b5cf6',
  '#ec4899','#14b8a6','#f59e0b','#64748b',
];

export default function RegionChart() {
  const [trends,  setTrends]  = useState([]);
  const [regions, setRegions] = useState([]);
  const [region,  setRegion]  = useState('');
  const [hours,   setHours]   = useState(24);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchSummary(24).then(data => setRegions(data.map(d => d.region)));
  }, []);

  useEffect(() => {
    setLoading(true);
    fetchTrends(region, hours)
      .then(data => setTrends(data))
      .catch(console.error)
      .finally(() => setLoading(false));
  }, [region, hours]);

  /* Build chart datasets */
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
      pointBorderColor: '#fff',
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

  const options = {
    responsive: true,
    maintainAspectRatio: false,
    interaction: { mode: 'index', intersect: false },
    plugins: {
      legend: {
        position: 'top',
        align: 'end',
        labels: {
          boxWidth: 10,
          boxHeight: 10,
          borderRadius: 3,
          useBorderRadius: true,
          font: { size: 12, family: 'Inter' },
          color: '#6b7280',
          padding: 16,
        },
      },
      tooltip: {
        backgroundColor: '#1a1a2e',
        titleColor: '#f9fafb',
        bodyColor: '#d1d5db',
        padding: 12,
        cornerRadius: 8,
        titleFont: { size: 12, weight: '600', family: 'Inter' },
        bodyFont: { size: 12, family: 'Inter' },
        callbacks: {
          label: ctx => ` ${ctx.dataset.label}: ${ctx.parsed.y?.toLocaleString() ?? '—'} vehicles`,
        },
      },
    },
    scales: {
      x: {
        grid: { color: '#f3f4f6', drawBorder: false },
        ticks: {
          font: { size: 11, family: 'Inter' },
          color: '#9ca3af',
          maxRotation: 0,
          maxTicksLimit: 12,
        },
        border: { display: false },
      },
      y: {
        grid: { color: '#f3f4f6', drawBorder: false },
        ticks: {
          font: { size: 11, family: 'Inter' },
          color: '#9ca3af',
          callback: v => v.toLocaleString(),
        },
        border: { display: false },
      },
    },
  };

  const totalForPeriod = trends.reduce((s, d) => s + (d.total_vehicle_count || 0), 0);
  const peakRow = trends.reduce((a, b) => (a.total_vehicle_count > b.total_vehicle_count ? a : b), trends[0] || {});

  return (
    <div>
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-[20px] font-semibold text-[#1a1a2e]">Traffic Trends</h1>
          <p className="text-[13px] text-[#9ca3af] mt-0.5">Hourly vehicle counts by region</p>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap gap-3 mb-5">
        <div className="flex items-center gap-1 bg-white border border-[#e8eaed] rounded-lg p-1">
          {[6, 12, 24, 48].map(h => (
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

        <select
          value={region}
          onChange={e => setRegion(e.target.value)}
          className="bg-white border border-[#e8eaed] text-[13px] text-[#4b5563]
                     rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-[#f97316]/30
                     focus:border-[#f97316] transition-all cursor-pointer"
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
          { label: 'Total vehicles',   value: totalForPeriod.toLocaleString(), icon: TrendingUp, color: '#f97316' },
          { label: 'Peak hour count',  value: (peakRow?.total_vehicle_count || 0).toLocaleString(), icon: TrendingUp, color: '#3b82f6' },
          { label: 'Regions charted',  value: allRegions.length, icon: TrendingUp, color: '#22c55e' },
        ].map(({ label, value, color }) => (
          <div key={label}
               className="flex items-center gap-3 bg-white border border-[#e8eaed] rounded-lg px-4 py-2.5">
            <span className="w-2 h-2 rounded-full" style={{ background: color }} />
            <span className="text-[12px] text-[#9ca3af]">{label}</span>
            <span className="text-[14px] font-semibold text-[#1a1a2e] tabular-nums">{value}</span>
          </div>
        ))}
      </div>

      {/* Chart card */}
      <div className="bg-white rounded-xl border border-[#e8eaed] p-5">
        {loading ? (
          <div className="flex items-center justify-center h-72">
            <div className="w-6 h-6 border-2 border-[#f97316] border-t-transparent rounded-full animate-spin" />
          </div>
        ) : trends.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-72 text-[#9ca3af] gap-2">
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
