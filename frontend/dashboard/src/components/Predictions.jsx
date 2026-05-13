import { useEffect, useState } from 'react';
import { useTimeContext } from '../App';
import { fetchPredictions, fetchModelMetrics, fetchBacktests, triggerPrediction, fetchPredictionStatus } from '../api';
import { Line } from 'react-chartjs-2';
import {
  Chart as ChartJS, CategoryScale, LinearScale, PointElement,
  LineElement, Title, Tooltip, Legend, Filler
} from 'chart.js';
import {
  Brain, TrendingUp, Play, RefreshCw, Clock,
  AlertCircle, CheckCircle, ArrowRight, Zap
} from 'lucide-react';
import { buildChartOptions, formatDate } from '../lib/utils';
import InfoTooltip from './InfoTooltip';

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, Title, Tooltip, Legend, Filler);

// ─── Status Badge ──────────────────────────────────────────────────────────────
function StatusBadge({ status }) {
  const configs = {
    running: { label: 'Training...', color: 'var(--info)', bg: 'rgba(59,130,246,0.1)', Icon: RefreshCw, spin: true },
    completed: { label: 'Up to date', color: 'var(--success)', bg: 'rgba(34,197,94,0.1)', Icon: CheckCircle, spin: false },
    failed: { label: 'Failed', color: 'var(--danger)', bg: 'rgba(220,38,38,0.1)', Icon: AlertCircle, spin: false },
    stale: { label: 'Data stale', color: 'var(--warning)', bg: 'rgba(245,158,11,0.1)', Icon: AlertCircle, spin: false },
    empty: { label: 'No data', color: 'var(--text-tertiary)', bg: 'rgba(156,163,175,0.1)', Icon: AlertCircle, spin: false },
  };
  const cfg = configs[status] || configs.empty;
  return (
    <span
      className="inline-flex items-center gap-1.5 text-[11px] font-medium px-2.5 py-1 rounded-full"
      style={{ color: cfg.color, background: cfg.bg }}
    >
      <cfg.Icon size={11} className={cfg.spin ? 'animate-spin' : ''} />
      {cfg.label}
    </span>
  );
}

// ─── Section Header ─────────────────────────────────────────────────────────────
function SectionHeader({ title, subtitle }) {
  return (
    <div className="mb-4">
      <h2 className="text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>{title}</h2>
      {subtitle && <p className="text-[12px] mt-0.5" style={{ color: 'var(--text-tertiary)' }}>{subtitle}</p>}
    </div>
  );
}

// ─── Stat Pill ─────────────────────────────────────────────────────────────────
function StatPill({ label, value, unit = '', tooltip }) {
  return (
    <div className="flex items-center gap-2 px-3 py-2 rounded-lg"
      style={{ background: 'var(--bg-base)', border: '1px solid var(--border-subtle)' }}>
      <div>
        <p className="text-[10px] font-medium uppercase tracking-wider" style={{ color: 'var(--text-tertiary)' }}>
          {label} {tooltip && <InfoTooltip text={tooltip} />}
        </p>
        <p className="text-[15px] font-bold tabular-nums mt-0.5" style={{ color: 'var(--text-primary)' }}>
          {value ?? '—'}{unit && <span className="text-[11px] font-normal ml-1" style={{ color: 'var(--text-tertiary)' }}>{unit}</span>}
        </p>
      </div>
    </div>
  );
}

// ─── Empty State ───────────────────────────────────────────────────────────────
function EmptyState({ title, description, action }) {
  return (
    <div className="flex flex-col items-center justify-center py-12 px-6 rounded-xl border"
      style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-subtle)', borderStyle: 'dashed' }}>
      <div className="w-10 h-10 rounded-full flex items-center justify-center mb-3"
        style={{ background: 'rgba(249,115,22,0.08)' }}>
        <AlertCircle size={18} style={{ color: 'var(--accent)' }} className="opacity-50" />
      </div>
      <p className="text-[13px] font-medium mb-1" style={{ color: 'var(--text-primary)' }}>{title}</p>
      <p className="text-[12px] text-center max-w-sm" style={{ color: 'var(--text-tertiary)' }}>{description}</p>
      {action}
    </div>
  );
}

// ─── Chart Card ─────────────────────────────────────────────────────────────────
function ChartCard({ title, subtitle, children, minHeight = 240 }) {
  return (
    <div className="rounded-xl border overflow-hidden"
      style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}>
      <div className="px-5 pt-4 pb-3 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>{title}</h3>
            {subtitle && <p className="text-[11px] mt-0.5" style={{ color: 'var(--text-tertiary)' }}>{subtitle}</p>}
          </div>
        </div>
      </div>
      <div className="px-5 py-4" style={{ minHeight }}>
        {children}
      </div>
    </div>
  );
}

// ─── Accuracy Bar ───────────────────────────────────────────────────────────────
function AccuracyBar({ label, value, max, color, tooltip }) {
  const pct = (value != null && max > 0) ? Math.min(100, (value / max) * 100) : 0;
  return (
    <div>
      <div className="flex items-center justify-between mb-1.5">
        <span className="text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
          {label} <InfoTooltip text={tooltip} />
        </span>
        <span className="text-[12px] font-bold tabular-nums" style={{ color }}>{value?.toFixed(2) ?? '—'}</span>
      </div>
      <div className="h-1.5 rounded-full overflow-hidden" style={{ background: 'var(--bg-base)' }}>
        <div className="h-full rounded-full transition-all duration-500" style={{ width: `${pct}%`, background: color }} />
      </div>
    </div>
  );
}

export default function Predictions() {
  const { hours } = useTimeContext();
  const [predictions, setPredictions] = useState([]);
  const [metrics, setMetrics] = useState([]);
  const [backtests, setBacktests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [triggering, setTriggering] = useState(false);
  const [triggerMsg, setTriggerMsg] = useState(null);
  const [jobStatus, setJobStatus] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('predictionJob'));
      if (saved && saved.status === 'running' && Date.now() - saved.ts < 15 * 60 * 1000) return 'running';
    } catch { /* ignore */ }
    return null;
  });

  const persistJob = (status) => {
    if (status === 'running') {
      localStorage.setItem('predictionJob', JSON.stringify({ status: 'running', ts: Date.now() }));
    } else {
      localStorage.removeItem('predictionJob');
    }
  };

  const handleTrigger = async () => {
    setTriggering(true);
    setTriggerMsg(null);
    try {
      const data = await triggerPrediction();
      setTriggerMsg({ type: data.status === 'started' ? 'success' : 'warn', text: data.message });
      if (data.status === 'started') {
        setJobStatus('running');
        persistJob('running');
      }
    } catch (err) {
      setTriggerMsg({ type: 'error', text: err.response?.data?.message || 'Failed to trigger prediction.' });
    } finally {
      setTriggering(false);
    }
  };

  // Poll while running
  useEffect(() => {
    if (jobStatus !== 'running') return;
    const poll = async () => {
      try {
        const s = await fetchPredictionStatus();
        setJobStatus(s.status);
        persistJob(s.status);
        if (s.status === 'completed') {
          const [p, m, b] = await Promise.all([
            fetchPredictions(null, 200),
            fetchModelMetrics(),
            fetchBacktests({ limit: 500 }),
          ]);
          setPredictions(p); setMetrics(m); setBacktests(b);
          setTriggerMsg({ type: 'success', text: 'Predictions updated.' });
        }
        if (s.status === 'failed') {
          setTriggerMsg({ type: 'error', text: 'Prediction job failed. Check Spark logs.' });
        }
      } catch { /* ignore */ }
    };
    poll();
    const id = setInterval(poll, 5000);
    return () => clearInterval(id);
  }, [jobStatus]);

  // Initial load
  useEffect(() => {
    setLoading(true);
    Promise.all([
      fetchPredictions(null, 200),
      fetchModelMetrics(),
      fetchBacktests({ limit: 500 }),
    ])
      .then(([p, m, b]) => { setPredictions(p); setMetrics(m); setBacktests(b); })
      .catch(console.error)
      .finally(() => setLoading(false));
  }, [hours]);

  // ─── Derived data ───────────────────────────────────────────────────────────────
  const now = new Date();

  // Upcoming predictions (target_time > now)
  const upcomingPredictions = predictions
    .filter(p => new Date(p.target_time) > now)
    .sort((a, b) => new Date(a.target_time) - new Date(b.target_time));

  // Historical predictions (target_time <= now)
  const historicalPredictions = predictions
    .filter(p => new Date(p.target_time) <= now)
    .sort((a, b) => new Date(b.target_time) - new Date(a.target_time));

  // Latest metrics per model
  const latestMetric = metrics.length > 0 ? metrics[0] : null;

  // Backtest stats
  const totalBacktests = backtests.length;
  const matchedBacktests = backtests.filter(b => b.congestion_match === true).length;
  const validBacktests = backtests.filter(b => b.absolute_error != null).length;
  const avgError = validBacktests > 0
    ? backtests.reduce((sum, b) => sum + (b.absolute_error || 0), 0) / validBacktests
    : null;
  const rmseMetric = backtests.length > 0 && backtests[0].squared_error != null
    ? Math.sqrt(backtests.reduce((sum, b) => sum + (b.squared_error || 0), 0) / validBacktests)
    : null;

  // Model status
  const modelStatus = (() => {
    if (jobStatus === 'running') return 'running';
    if (!latestMetric) return 'empty';
    const ageHours = latestMetric.trained_at
      ? (now - new Date(latestMetric.trained_at)) / 3600000
      : Infinity;
    if (ageHours > 24) return 'stale';
    if (totalBacktests > 0) return 'completed';
    return 'empty';
  })();

  // Chart data: upcoming timeline
  const upcomingChart = {
    labels: upcomingPredictions.slice(0, 50).map(p => {
      const t = new Date(p.target_time);
      return t.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    }),
    datasets: [{
      label: 'Predicted Vehicles',
      data: upcomingPredictions.slice(0, 50).map(p => Math.round(p.predicted_vehicle_count)),
      borderColor: 'var(--accent)',
      backgroundColor: 'rgba(249,115,22,0.07)',
      borderWidth: 2,
      pointRadius: 3,
      pointHoverRadius: 5,
      tension: 0.4,
      fill: true,
    }],
  };

  // Chart data: historical vs actual
  const historicalChart = {
    labels: historicalPredictions.slice(0, 50).map(p => {
      const t = new Date(p.target_time);
      return t.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    }),
    datasets: [{
      label: 'Predicted Vehicles',
      data: historicalPredictions.slice(0, 50).map(p => Math.round(p.predicted_vehicle_count)),
      borderColor: '#f97316',
      backgroundColor: 'rgba(249,115,22,0.07)',
      borderWidth: 2,
      pointRadius: 2,
      tension: 0.4,
      fill: true,
    }],
  };

  // Backtest error over time
  const backtestChart = {
    labels: [...backtests].reverse().slice(0, 80).map(b => {
      const t = new Date(b.target_time);
      return t.toLocaleTimeString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    }),
    datasets: [{
      label: 'Absolute Error (vehicles)',
      data: [...backtests].reverse().slice(0, 80).map(b => b.absolute_error),
      borderColor: '#dc2626',
      backgroundColor: 'rgba(220,38,38,0.07)',
      borderWidth: 2,
      pointRadius: 2,
      tension: 0.3,
      fill: true,
    }],
  };

  const chartOpts = buildChartOptions({
    plugins: { legend: { display: false } },
    scales: {
      x: { grid: { color: 'var(--chart-grid)' }, ticks: { color: 'var(--text-tertiary)', font: { size: 10 } } },
      y: { grid: { color: 'var(--chart-grid)' }, ticks: { color: 'var(--text-tertiary)', font: { size: 10 } } },
    },
  });

  // ─── Render ─────────────────────────────────────────────────────────────────────
  return (
    <div className="space-y-5">

      {/* ── Header: title + status + run button ───────────────────────────────── */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <h1 className="text-[18px] font-semibold" style={{ color: 'var(--text-primary)' }}>
              Traffic Forecast
            </h1>
            <StatusBadge status={modelStatus} />
          </div>
          <p className="text-[12px]" style={{ color: 'var(--text-tertiary)' }}>
            {latestMetric?.trained_at
              ? `Last trained: ${formatDate(latestMetric.trained_at)}`
              : 'Model not yet trained'}
            {latestMetric && latestMetric.num_training_rows != null && (
              <> &middot; {latestMetric.num_training_rows.toLocaleString()} training samples</>
            )}
          </p>
        </div>
        <button
          onClick={handleTrigger}
          disabled={triggering || jobStatus === 'running'}
          className="flex items-center gap-2 text-[12px] font-medium px-4 py-2 rounded-lg border transition disabled:opacity-50 disabled:cursor-not-allowed shrink-0"
          style={{ borderColor: 'var(--accent)', color: 'var(--accent)', background: 'var(--accent-soft)' }}
          onMouseEnter={e => { if (!triggering && jobStatus !== 'running') e.currentTarget.style.opacity = '0.85'; }}
          onMouseLeave={e => e.currentTarget.style.opacity = '1'}
        >
          {triggering ? (
            <RefreshCw size={13} className="animate-spin" />
          ) : jobStatus === 'running' ? (
            <RefreshCw size={13} className="animate-spin" />
          ) : (
            <Zap size={13} />
          )}
          {jobStatus === 'running' ? 'Training...' : triggering ? 'Starting...' : 'Run Forecast'}
        </button>
      </div>

      {/* ── Status messages ───────────────────────────────────────────────────── */}
      {triggerMsg && (
        <div className="flex items-center gap-2 text-[12px] px-3 py-2 rounded-lg"
          style={{
            background: triggerMsg.type === 'success' ? 'rgba(34,197,94,0.1)' : triggerMsg.type === 'warn' ? 'rgba(245,158,11,0.1)' : 'rgba(220,38,38,0.1)',
            color: triggerMsg.type === 'success' ? 'var(--success)' : triggerMsg.type === 'warn' ? 'var(--warning)' : 'var(--danger)',
          }}>
          {triggerMsg.type === 'success' ? <CheckCircle size={13} /> : <AlertCircle size={13} />}
          {triggerMsg.text}
        </div>
      )}

      {/* ── Metric pills: at a glance ─────────────────────────────────────────── */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
        <StatPill label="Upcoming" value={upcomingPredictions.length} tooltip="Number of future predictions available." />
        <StatPill label="Historical" value={historicalPredictions.length} tooltip="Predictions whose target time has passed." />
        <StatPill
          label="MAE"
          value={latestMetric?.mae?.toFixed(2) ?? avgError?.toFixed(2)}
          unit="veh"
          tooltip="Mean Absolute Error — average gap between prediction and reality. Lower is better."
        />
        <StatPill
          label="RMSE"
          value={rmseMetric?.toFixed(2) ?? latestMetric?.rmse?.toFixed(2)}
          unit="veh"
          tooltip="Root Mean Square Error — penalizes large mistakes more. Lower is better."
        />
        <StatPill
          label="Baseline"
          value={latestMetric?.baseline_mae?.toFixed(2)}
          unit="veh"
          tooltip="Naive baseline (last observation = next prediction). Model should beat this."
        />
        <StatPill
          label="Accuracy"
          value={totalBacktests > 0 ? Math.round((matchedBacktests / totalBacktests) * 100) : null}
          unit="%"
          tooltip="Percentage of backtests where predicted congestion level matched actual."
        />
      </div>

      {/* ── Model details ────────────────────────────────────────────────────── */}
      {latestMetric && (
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-[12px]" style={{ color: 'var(--text-secondary)' }}>
          <span>Model: <strong style={{ color: 'var(--text-primary)' }}>{latestMetric.model_name}</strong></span>
          <span>Horizon: <strong style={{ color: 'var(--text-primary)' }}>{latestMetric.horizon_minutes} min</strong></span>
          <span>Training: <strong style={{ color: 'var(--text-primary)' }}>{latestMetric.num_training_rows?.toLocaleString()}</strong></span>
          <span>Test set: <strong style={{ color: 'var(--text-primary)' }}>{latestMetric.num_test_rows?.toLocaleString()}</strong></span>
        </div>
      )}

      {/* ── Charts: Upcoming + Historical side by side ───────────────────────── */}
      {loading ? (
        <div className="flex items-center justify-center h-48">
          <RefreshCw size={18} className="animate-spin" style={{ color: 'var(--accent)' }} />
        </div>
      ) : predictions.length === 0 ? (
        <EmptyState
          title="No forecasts yet"
          description={
            latestMetric
              ? 'Predictions are being generated. Run the forecast job to create new predictions.'
              : 'Traffic forecasts are generated by a RandomForest model. Run the forecast job to collect observations and train the model.'
          }
          action={
            <button
              onClick={handleTrigger}
              disabled={triggering || jobStatus === 'running'}
              className="mt-3 text-[12px] font-medium px-4 py-1.5 rounded-lg border transition disabled:opacity-50"
              style={{ borderColor: 'var(--accent)', color: 'var(--accent)', background: 'transparent' }}
            >
              {jobStatus === 'running' ? 'Training...' : 'Run First Forecast'}
            </button>
          }
        />
      ) : (
        <>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Upcoming forecast */}
            <ChartCard
              title="Upcoming Forecast"
              subtitle={`${upcomingPredictions.length} predictions ahead`}
              minHeight={200}
            >
              <div style={{ height: '180px', position: 'relative' }}>
                <Line data={upcomingChart} options={chartOpts} />
              </div>
              {upcomingPredictions.length === 0 && (
                <div className="absolute inset-0 flex items-center justify-center">
                  <p className="text-[12px]" style={{ color: 'var(--text-tertiary)' }}>
                    No future predictions available
                  </p>
                </div>
              )}
            </ChartCard>

            {/* Historical predictions */}
            <ChartCard
              title="Historical Forecast"
              subtitle={`${historicalPredictions.length} predictions in the past`}
              minHeight={200}
            >
              <div style={{ height: '180px', position: 'relative' }}>
                <Line data={historicalChart} options={chartOpts} />
              </div>
              {historicalPredictions.length === 0 && (
                <div className="absolute inset-0 flex items-center justify-center">
                  <p className="text-[12px]" style={{ color: 'var(--text-tertiary)' }}>
                    No historical predictions yet
                  </p>
                </div>
              )}
            </ChartCard>
          </div>

          {/* ── Backtest accuracy section ─────────────────────────────────────── */}
          <div className="rounded-xl border overflow-hidden"
            style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}>
            <div className="px-5 pt-4 pb-3 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                    Backtest Results
                  </h3>
                  <p className="text-[11px] mt-0.5" style={{ color: 'var(--text-tertiary)' }}>
                    How well past predictions matched reality &mdash; {totalBacktests} backtests
                    {totalBacktests > 0 && matchedBacktests > 0 && (
                      <span className="ml-2" style={{ color: 'var(--success)' }}>
                        {Math.round((matchedBacktests / totalBacktests) * 100)}% congestion match
                      </span>
                    )}
                  </p>
                </div>
                {latestMetric && (
                  <div className="flex items-center gap-4 text-[11px]" style={{ color: 'var(--text-tertiary)' }}>
                    <span>Model vs Baseline:</span>
                    <span style={{ color: 'var(--accent)' }}>
                      MAE {latestMetric.mae?.toFixed(2)} vs {latestMetric.baseline_mae?.toFixed(2)}
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* Accuracy bars */}
            {latestMetric && (
              <div className="px-5 py-4 grid grid-cols-1 sm:grid-cols-2 gap-4 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
                <AccuracyBar
                  label="MAE (Model)"
                  value={latestMetric.mae}
                  max={latestMetric.baseline_mae || 10}
                  color="var(--accent)"
                  tooltip="Mean Absolute Error of the RandomForest model."
                />
                <AccuracyBar
                  label="RMSE (Model)"
                  value={latestMetric.rmse}
                  max={latestMetric.baseline_rmse || 10}
                  color="#3b82f6"
                  tooltip="Root Mean Square Error of the RandomForest model."
                />
                <AccuracyBar
                  label="Baseline MAE"
                  value={latestMetric.baseline_mae}
                  max={latestMetric.baseline_mae || 10}
                  color="var(--text-tertiary)"
                  tooltip="Naive baseline MAE — model should be lower to prove value."
                />
                <AccuracyBar
                  label="Baseline RMSE"
                  value={latestMetric.baseline_rmse}
                  max={latestMetric.baseline_rmse || 10}
                  color="var(--text-tertiary)"
                  tooltip="Naive baseline RMSE — model should be lower to prove value."
                />
              </div>
            )}

            {/* Backtest error chart */}
            <div className="px-5 py-4">
              <div style={{ height: '180px' }}>
                {backtests.length > 0 ? (
                  <Line data={backtestChart} options={buildChartOptions({
                    plugins: {
                      legend: { display: true, labels: { color: 'var(--text-tertiary)', font: { size: 10 } } },
                    },
                    scales: {
                      x: { grid: { color: 'var(--chart-grid)' }, ticks: { color: 'var(--text-tertiary)', font: { size: 9 }, maxTicksLimit: 8 } },
                      y: { grid: { color: 'var(--chart-grid)' }, ticks: { color: 'var(--text-tertiary)', font: { size: 10 } } },
                    },
                  })} />
                ) : (
                  <div className="flex flex-col items-center justify-center h-full gap-2" style={{ color: 'var(--text-tertiary)' }}>
                    <Brain size={20} className="opacity-30" />
                    <p className="text-[12px]">
                      No backtests yet &mdash; predictions need time to accumulate before they can be compared to actual observations.
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* ── Predictions table ─────────────────────────────────────────────── */}
          <div className="rounded-xl border overflow-hidden"
            style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}>
            <div className="px-5 py-3 border-b flex items-center justify-between"
              style={{ borderColor: 'var(--border-subtle)' }}>
              <h3 className="text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>All Predictions</h3>
              <span className="text-[11px]" style={{ color: 'var(--text-tertiary)' }}>{predictions.length} rows</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-[12px]">
                <thead>
                  <tr style={{ background: 'var(--bg-base)' }}>
                    {['Camera', 'Target Time', 'Horizon', 'Predicted', 'Congestion', 'Model'].map(h => (
                      <th key={h} className="px-4 py-2.5 text-left text-[10px] font-semibold uppercase tracking-wider"
                        style={{ color: 'var(--text-tertiary)' }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {predictions.slice(0, 30).map((p, i) => (
                    <tr key={`${p.camera_id}-${p.target_time}`} className="border-t transition-colors"
                      style={{ borderColor: 'var(--border-subtle)', background: i % 2 === 0 ? 'var(--bg-surface)' : 'var(--bg-base)' }}
                      onMouseEnter={e => e.currentTarget.style.background = 'rgba(249,115,22,0.03)'}
                      onMouseLeave={e => e.currentTarget.style.background = i % 2 === 0 ? 'var(--bg-surface)' : 'var(--bg-base)'}
                    >
                      <td className="px-4 py-2.5 font-medium" style={{ color: 'var(--text-primary)' }}>
                        <div className="flex items-center gap-1.5">
                          <Clock size={10} style={{ color: 'var(--text-tertiary)' }} />
                          {p.camera_id}
                        </div>
                      </td>
                      <td className="px-4 py-2.5 tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                        {formatDate(p.target_time)}
                      </td>
                      <td className="px-4 py-2.5 tabular-nums" style={{ color: 'var(--text-tertiary)' }}>
                        {p.horizon_minutes}m
                      </td>
                      <td className="px-4 py-2.5 tabular-nums font-bold" style={{ color: 'var(--accent)' }}>
                        {Math.round(p.predicted_vehicle_count)}
                      </td>
                      <td className="px-4 py-2.5">
                        <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full"
                          style={{
                            color: p.predicted_congestion_level === 'high' ? 'var(--danger)' :
                                   p.predicted_congestion_level === 'medium' ? 'var(--warning)' :
                                   p.predicted_congestion_level === 'low' ? 'var(--success)' : 'var(--text-tertiary)',
                            background: p.predicted_congestion_level === 'high' ? 'rgba(220,38,38,0.1)' :
                                        p.predicted_congestion_level === 'medium' ? 'rgba(245,158,11,0.1)' :
                                        p.predicted_congestion_level === 'low' ? 'rgba(34,197,94,0.1)' : 'var(--bg-base)',
                          }}>
                          {p.predicted_congestion_level || '—'}
                        </span>
                      </td>
                      <td className="px-4 py-2.5" style={{ color: 'var(--text-tertiary)' }}>
                        {p.model_name}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
