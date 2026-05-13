import { useEffect, useState } from 'react';
import { useTimeContext } from '../App';
import { fetchSystemHealth, fetchLatencyTrend } from '../api';
import { Line } from 'react-chartjs-2';
import {
  Chart as ChartJS, CategoryScale, LinearScale, PointElement,
  LineElement, Title, Tooltip, Legend, Filler
} from 'chart.js';
import {
  HeartPulse, Clock, Database, Zap, Activity, AlertTriangle,
  Server, BrainCircuit, ArrowUpRight
} from 'lucide-react';
import { buildChartOptions, formatDate, getRecommendedGranularity } from '../lib/utils';
import InfoTooltip from './InfoTooltip';

ChartJS.register(
  CategoryScale, LinearScale, PointElement,
  LineElement, Title, Tooltip, Legend, Filler
);

function StatusCard({ title, value, sub, icon: Icon, status = 'ok' }) {
  const statusColor = status === 'ok' ? 'var(--success)' : status === 'warn' ? 'var(--warning)' : 'var(--danger)';
  return (
    <div className="rounded-xl border p-4"
      style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}>
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-lg flex items-center justify-center"
            style={{ background: statusColor + '18' }}>
            <Icon size={16} style={{ color: statusColor }} />
          </div>
          <span className="text-[12px] font-medium" style={{ color: 'var(--text-tertiary)' }}>{title}</span>
        </div>
        <span className="w-2 h-2 rounded-full" style={{ background: statusColor }} />
      </div>
      <p className="text-[18px] font-bold tabular-nums" style={{ color: 'var(--text-primary)' }}>{value}</p>
      {sub && <p className="text-[11px] mt-1" style={{ color: 'var(--text-tertiary)' }}>{sub}</p>}
    </div>
  );
}

export default function SystemHealth() {
  const { hours } = useTimeContext();
  const [health, setHealth] = useState(null);
  const [latency, setLatency] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    Promise.all([
      fetchSystemHealth(),
      fetchLatencyTrend(Math.min(hours, 48), getRecommendedGranularity(Math.min(hours, 48))),
    ])
      .then(([h, l]) => {
        setHealth(h);
        setLatency(l);
      })
      .catch(console.error)
      .finally(() => setLoading(false));
  }, [hours]);

  const latencyChartData = {
    labels: latency.map(d => {
      const t = new Date(d.time_bucket);
      return t.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    }),
    datasets: [
      {
        label: 'Model Latency',
        data: latency.map(d => d.avg_model_latency_ms),
        borderColor: '#f97316',
        backgroundColor: 'rgba(249,115,22,0.08)',
        borderWidth: 2,
        pointRadius: 2,
        tension: 0.4,
        fill: true,
      },
      {
        label: 'Function Latency',
        data: latency.map(d => d.avg_function_latency_ms),
        borderColor: '#3b82f6',
        backgroundColor: 'rgba(59,130,246,0.08)',
        borderWidth: 2,
        pointRadius: 2,
        tension: 0.4,
        fill: true,
      },
      {
        label: 'DB Latency',
        data: latency.map(d => d.avg_db_latency_ms),
        borderColor: '#22c55e',
        backgroundColor: 'rgba(34,197,94,0.08)',
        borderWidth: 2,
        pointRadius: 2,
        tension: 0.4,
        fill: true,
      },
    ],
  };

  const options = buildChartOptions({ plugins: { legend: { display: true } } });

  const backendOk = health !== null;

  const lastObsAge = health?.last_observation_time
    ? Math.round((Date.now() - new Date(health.last_observation_time).getTime()) / 60000)
    : null;

  const sparkAge = health?.spark_last_run
    ? Math.round((Date.now() - new Date(health.spark_last_run).getTime()) / 60000)
    : null;

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-[20px] font-semibold" style={{ color: 'var(--text-primary)' }}>System Health</h1>
          <p className="text-[13px] mt-0.5" style={{ color: 'var(--text-tertiary)' }}>
            Pipeline status, latency trends, and model metrics
          </p>
        </div>
      </div>

      {/* Status cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <StatusCard
          title="Last Observation"
          value={lastObsAge !== null ? `${lastObsAge}m ago` : '—'}
          sub={health?.last_observation_time ? formatDate(health.last_observation_time) : 'No data'}
          icon={Clock}
          status={!backendOk ? 'error' : (lastObsAge !== null && lastObsAge > 60 ? 'warn' : 'ok')}
        />
        <StatusCard
          title={<>Observations (24h) <InfoTooltip text="Total traffic observation records processed in the last 24 hours." /></>}
          value={backendOk ? (health?.total_observations_24h?.toLocaleString() || '0') : '—'}
          sub={backendOk ? 'Total processed records' : 'Backend unreachable'}
          icon={Database}
          status={!backendOk ? 'error' : 'ok'}
        />
        <StatusCard
          title={<>Spark Last Run <InfoTooltip text="When the prediction model was last trained and forecasts were generated." /></>}
          value={sparkAge !== null ? `${sparkAge}m ago` : '—'}
          sub={health?.spark_last_run ? formatDate(health.spark_last_run) : 'No predictions'}
          icon={BrainCircuit}
          status={!backendOk ? 'error' : (sparkAge !== null && sparkAge > 120 ? 'warn' : 'ok')}
        />
        <StatusCard
          title="DB Status"
          value={health?.db_status === 'connected' ? 'Connected' : 'Error'}
          sub="PostgreSQL connectivity"
          icon={Server}
          status={health?.db_status === 'connected' ? 'ok' : 'error'}
        />
      </div>

      {/* Model metric */}
      {health?.latest_model_metric && (
        <div className="rounded-xl border p-5"
          style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}>
          <div className="flex items-center gap-2 mb-4">
            <Activity size={14} style={{ color: 'var(--text-tertiary)' }} />
            <h2 className="text-[14px] font-semibold" style={{ color: 'var(--text-primary)' }}>Latest Model Metric</h2>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div>
              <p className="text-[11px] font-medium mb-1" style={{ color: 'var(--text-tertiary)' }}>Model</p>
              <p className="text-[14px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                {health.latest_model_metric.model_name}
              </p>
            </div>
            <div>
              <p className="text-[11px] font-medium mb-1" style={{ color: 'var(--text-tertiary)' }}>Horizon</p>
              <p className="text-[14px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                {health.latest_model_metric.horizon_minutes} min
              </p>
            </div>
            <div>
              <p className="text-[11px] font-medium mb-1" style={{ color: 'var(--text-tertiary)' }}>Training Rows</p>
              <p className="text-[14px] font-semibold tabular-nums" style={{ color: 'var(--text-primary)' }}>
                {health.latest_model_metric.num_training_rows?.toLocaleString() || '—'}
              </p>
            </div>
            <div>
              <p className="text-[11px] font-medium mb-1" style={{ color: 'var(--text-tertiary)' }}>MAE / RMSE</p>
              <p className="text-[14px] font-semibold tabular-nums" style={{ color: 'var(--text-primary)' }}>
                {health.latest_model_metric.mae?.toFixed(2) || '—'} / {health.latest_model_metric.rmse?.toFixed(2) || '—'}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Latency trend */}
      <div className="rounded-xl border p-5"
        style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}>
        <div className="flex items-center gap-2 mb-4">
          <Zap size={14} style={{ color: 'var(--text-tertiary)' }} />
          <h2 className="text-[14px] font-semibold" style={{ color: 'var(--text-primary)' }}>Inference Latency Trend</h2>
        </div>
        {loading ? (
          <div className="flex items-center justify-center h-64">
            <div className="w-6 h-6 border-2 rounded-full animate-spin"
              style={{ borderColor: 'var(--accent)', borderTopColor: 'transparent' }} />
          </div>
        ) : latency.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-64 gap-2" style={{ color: 'var(--text-tertiary)' }}>
            <AlertTriangle size={24} className="opacity-30" />
            <p className="text-[13px]">No latency data</p>
          </div>
        ) : (
          <div style={{ height: '280px' }}>
            <Line data={latencyChartData} options={options} />
          </div>
        )}
      </div>

      {/* Pipeline tips */}
      <div className="rounded-xl border p-4 flex items-start gap-3"
        style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}>
        <HeartPulse size={18} style={{ color: 'var(--text-tertiary)', marginTop: 2 }} />
        <div className="text-[12px] space-y-1" style={{ color: 'var(--text-secondary)' }}>
          <p><strong style={{ color: 'var(--text-primary)' }}>Pipeline:</strong> Poller → OpenFaaS → YOLO → Postgres → Spark → Predictions</p>
          <p>If observations stop updating, check <code className="px-1 py-0.5 rounded font-mono text-[11px]"
            style={{ background: 'var(--bg-base)', color: 'var(--text-primary)' }}>camera_poller.py</code> and <code className="px-1 py-0.5 rounded font-mono text-[11px]"
            style={{ background: 'var(--bg-base)', color: 'var(--text-primary)' }}>image-pipeline</code> function status.</p>
        </div>
      </div>
    </div>
  );
}
