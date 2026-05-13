import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useTimeContext } from '../App';
import {
  fetchCameraMetadata, fetchCameraMinuteCounts, fetchCameraHourlySummary,
  fetchCameraPredictionsVsActual, fetchSnapshots
} from '../api';
import { Line, Bar } from 'react-chartjs-2';
import {
  Chart as ChartJS, CategoryScale, LinearScale, PointElement,
  LineElement, BarElement, Title, Tooltip, Legend, Filler
} from 'chart.js';
import {
  Camera, MapPin, Navigation, Clock, Image as ImageIcon,
  Car, Truck, Bus, Bike, TrendingUp, AlertTriangle
} from 'lucide-react';
import { trafficLabel, formatDate, buildChartOptions } from '../lib/utils';

ChartJS.register(
  CategoryScale, LinearScale, PointElement,
  LineElement, BarElement, Title, Tooltip, Legend, Filler
);

function Section({ title, icon: Icon, children }) {
  return (
    <div className="rounded-xl border overflow-hidden"
      style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}>
      <div className="flex items-center gap-2 px-5 py-3 border-b"
        style={{ borderColor: 'var(--border-subtle)' }}>
        {Icon && <Icon size={14} style={{ color: 'var(--text-tertiary)' }} />}
        <h2 className="text-[14px] font-semibold" style={{ color: 'var(--text-primary)' }}>{title}</h2>
      </div>
      <div className="p-5">{children}</div>
    </div>
  );
}

export default function CameraDetail() {
  const { cameraId } = useParams();
  const { hours } = useTimeContext();
  const [meta, setMeta] = useState(null);
  const [minutes, setMinutes] = useState([]);
  const [hourly, setHourly] = useState([]);
  const [vsActual, setVsActual] = useState([]);
  const [snapshots, setSnapshots] = useState([]);
  const [loading, setLoading] = useState(true);
  const [previewUrl, setPreviewUrl] = useState(null);

  useEffect(() => {
    setLoading(true);
    Promise.all([
      fetchCameraMetadata(cameraId),
      fetchCameraMinuteCounts(cameraId, hours),
      fetchCameraHourlySummary(cameraId, Math.max(hours, 72)),
      fetchCameraPredictionsVsActual(cameraId, 100),
      fetchSnapshots(cameraId, 12),
    ])
      .then(([m, min, hr, vs, sn]) => {
        setMeta(m);
        setMinutes(min);
        setHourly(hr);
        setVsActual(vs);
        setSnapshots(sn);
      })
      .catch(console.error)
      .finally(() => setLoading(false));
  }, [cameraId, hours]);

  const badge = trafficLabel(meta ? 0 : null);
  const latestMinute = minutes[minutes.length - 1];
  if (latestMinute) {
    const b = trafficLabel(latestMinute.avg_vehicle_count);
    badge.label = b.label; badge.color = b.color; badge.bg = b.bg;
  }

  const minuteChart = {
    labels: minutes.map(d => {
      const t = new Date(d.minute);
      return t.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    }),
    datasets: [{
      label: 'Avg Vehicles',
      data: minutes.map(d => d.avg_vehicle_count),
      borderColor: '#f97316',
      backgroundColor: 'rgba(249,115,22,0.08)',
      borderWidth: 2,
      pointRadius: 2,
      pointHoverRadius: 5,
      tension: 0.4,
      fill: true,
    }],
  };

  const hourlyChart = {
    labels: hourly.map(d => {
      const t = new Date(d.hour);
      return t.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    }),
    datasets: [
      {
        label: 'Avg',
        data: hourly.map(d => d.avg_vehicle_count),
        borderColor: '#3b82f6',
        backgroundColor: 'rgba(59,130,246,0.08)',
        borderWidth: 2,
        pointRadius: 2,
        tension: 0.4,
        fill: true,
        type: 'line',
      },
      {
        label: 'Peak',
        data: hourly.map(d => d.peak_vehicle_count),
        backgroundColor: 'rgba(139,92,246,0.25)',
        borderRadius: 4,
        type: 'bar',
      },
    ],
  };

  const vsChart = {
    labels: [...vsActual].reverse().map(d => {
      const t = new Date(d.target_time);
      return t.toLocaleTimeString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    }),
    datasets: [
      {
        label: 'Predicted',
        data: [...vsActual].reverse().map(d => d.predicted_vehicle_count),
        borderColor: '#f97316',
        backgroundColor: 'rgba(249,115,22,0.08)',
        borderWidth: 2,
        pointRadius: 3,
        tension: 0.3,
        fill: false,
      },
      {
        label: 'Actual',
        data: [...vsActual].reverse().map(d => d.actual_vehicle_count),
        borderColor: '#22c55e',
        backgroundColor: 'rgba(34,197,94,0.08)',
        borderWidth: 2,
        pointRadius: 3,
        tension: 0.3,
        fill: false,
      },
    ],
  };

  const chartOpts = buildChartOptions({
    plugins: { legend: { display: true } },
  });

  return (
    <div className="space-y-5">
      {/* Header + Meta */}
      <div className="flex flex-col lg:flex-row gap-5">
        <div className="flex-1 rounded-xl border p-5"
          style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}>
          <div className="flex items-start justify-between mb-4">
            <div>
              <div className="flex items-center gap-2 mb-1">
                <Camera size={13} style={{ color: 'var(--accent)' }} />
                <span className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-tertiary)' }}>
                  Camera #{cameraId}
                </span>
                {meta?.is_active === false && (
                  <span className="text-[9px] font-bold px-1.5 py-0.5 rounded"
                    style={{ background: 'rgba(220,38,38,0.15)', color: 'var(--danger)' }}>INACTIVE</span>
                )}
              </div>
              <h1 className="text-[18px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                {meta?.description || 'Unknown Camera'}
              </h1>
            </div>
            <span className="px-2.5 py-1 rounded-full text-[11px] font-semibold"
              style={{ color: badge.color, background: badge.bg }}>
              {badge.label}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[12px]">
            <div className="flex items-center gap-2" style={{ color: 'var(--text-secondary)' }}>
              <MapPin size={12} style={{ color: 'var(--text-tertiary)' }} />
              {meta?.region}{meta?.district ? ` / ${meta.district}` : ''}
            </div>
            <div className="flex items-center gap-2" style={{ color: 'var(--text-secondary)' }}>
              <Navigation size={12} style={{ color: 'var(--text-tertiary)' }} />
              {meta?.latitude?.toFixed(5) || '—'}, {meta?.longitude?.toFixed(5) || '—'}
            </div>
            {latestMinute && (
              <div className="flex items-center gap-2" style={{ color: 'var(--text-secondary)' }}>
                <Clock size={12} style={{ color: 'var(--text-tertiary)' }} />
                Latest: {formatDate(latestMinute.minute)}
              </div>
            )}
          </div>
        </div>

        {/* Class breakdown */}
        <div className="lg:w-80 rounded-xl border p-5"
          style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}>
          <h3 className="text-[13px] font-semibold mb-3" style={{ color: 'var(--text-primary)' }}>Latest Breakdown</h3>
          {latestMinute ? (
            <div className="grid grid-cols-2 gap-3">
              {[
                { icon: Car, label: 'Cars', val: Math.round(latestMinute.avg_vehicle_count || 0) },
                { icon: Bike, label: 'Motorcycles', val: '—' },
                { icon: Truck, label: 'Trucks', val: '—' },
                { icon: Bus, label: 'Buses', val: '—' },
              ].map(({ icon: Icon, label, val }) => (
                <div key={label} className="rounded-lg p-2.5"
                  style={{ background: 'var(--bg-base)' }}>
                  <div className="flex items-center gap-1.5 mb-1">
                    <Icon size={11} style={{ color: 'var(--text-tertiary)' }} />
                    <span className="text-[10px] font-medium" style={{ color: 'var(--text-tertiary)' }}>{label}</span>
                  </div>
                  <p className="text-[16px] font-semibold tabular-nums" style={{ color: 'var(--text-primary)' }}>{val}</p>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-[12px] text-center py-4" style={{ color: 'var(--text-tertiary)' }}>No recent data</p>
          )}
        </div>
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <Section title="Per-Minute Traffic" icon={TrendingUp}>
          {loading ? (
            <div className="flex items-center justify-center h-56">
              <div className="w-6 h-6 border-2 rounded-full animate-spin"
                style={{ borderColor: 'var(--accent)', borderTopColor: 'transparent' }} />
            </div>
          ) : minutes.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-56 gap-2" style={{ color: 'var(--text-tertiary)' }}>
              <AlertTriangle size={24} className="opacity-30" />
              <p className="text-[13px]">No per-minute data</p>
            </div>
          ) : (
            <div style={{ height: '240px' }}>
              <Line data={minuteChart} options={chartOpts} />
            </div>
          )}
        </Section>

        <Section title="Hourly Summary" icon={Clock}>
          {loading ? (
            <div className="flex items-center justify-center h-56">
              <div className="w-6 h-6 border-2 rounded-full animate-spin"
                style={{ borderColor: 'var(--accent)', borderTopColor: 'transparent' }} />
            </div>
          ) : hourly.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-56 gap-2" style={{ color: 'var(--text-tertiary)' }}>
              <AlertTriangle size={24} className="opacity-30" />
              <p className="text-[13px]">No hourly data</p>
            </div>
          ) : (
            <div style={{ height: '240px' }}>
              <Bar data={hourlyChart} options={chartOpts} />
            </div>
          )}
        </Section>
      </div>

      {/* Prediction vs Actual */}
      <Section title="Prediction vs Actual" icon={TrendingUp}>
        {loading ? (
          <div className="flex items-center justify-center h-56">
            <div className="w-6 h-6 border-2 rounded-full animate-spin"
              style={{ borderColor: 'var(--accent)', borderTopColor: 'transparent' }} />
          </div>
        ) : vsActual.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-56 gap-2" style={{ color: 'var(--text-tertiary)' }}>
            <AlertTriangle size={24} className="opacity-30" />
            <p className="text-[13px]">No backtest data for this camera</p>
          </div>
        ) : (
          <div style={{ height: '280px' }}>
            <Line data={vsChart} options={chartOpts} />
          </div>
        )}
      </Section>

      {/* Snapshots */}
      <Section title="MinIO Snapshots" icon={ImageIcon}>
        {snapshots.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-32 gap-2" style={{ color: 'var(--text-tertiary)' }}>
            <ImageIcon size={24} className="opacity-30" />
            <p className="text-[13px]">No snapshots stored</p>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
            {snapshots.map(snap => (
              <button
                key={snap.id}
                onClick={() => setPreviewUrl(snap.snapshot_url)}
                className="group relative rounded-lg border overflow-hidden text-left transition-shadow hover:shadow-md"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                <img
                  src={snap.snapshot_url}
                  alt={snap.camera_id}
                  className="w-full h-32 object-cover"
                  loading="lazy"
                />
                <div className="absolute inset-x-0 bottom-0 p-2"
                  style={{ background: 'linear-gradient(transparent, rgba(0,0,0,0.7))' }}>
                  <p className="text-[10px] text-white/80">{formatDate(snap.captured_at)}</p>
                  <p className="text-[11px] font-semibold text-white">{snap.total_vehicle_count} vehicles</p>
                </div>
              </button>
            ))}
          </div>
        )}
      </Section>

      {/* Preview modal */}
      {previewUrl && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ background: 'rgba(0,0,0,0.8)' }}
          onClick={() => setPreviewUrl(null)}
        >
          <div className="relative max-w-4xl max-h-[90vh]">
            <button
              onClick={() => setPreviewUrl(null)}
              className="absolute -top-10 right-0 text-white hover:text-orange-400 transition"
            >
              <span className="text-[14px] font-medium">Close</span>
            </button>
            <img
              src={previewUrl}
              alt="Preview"
              className="max-w-full max-h-[85vh] rounded-lg shadow-2xl border border-white/10"
              onClick={e => e.stopPropagation()}
            />
          </div>
        </div>
      )}
    </div>
  );
}
