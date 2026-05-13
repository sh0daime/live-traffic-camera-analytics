import { useEffect, useState } from 'react';
import { useTimeContext } from '../App';
import { fetchPredictions, fetchModelMetrics, fetchBacktests, triggerPrediction, fetchPredictionStatus } from '../api';
import { Line, Bar } from 'react-chartjs-2';
import {
  Chart as ChartJS, CategoryScale, LinearScale, PointElement,
  LineElement, BarElement, Title, Tooltip, Legend, Filler
} from 'chart.js';
import {
  Brain, Gauge, Target, Layers, TrendingUp, AlertTriangle,
  CheckCircle2, XCircle, Play
} from 'lucide-react';
import { buildChartOptions, formatDate } from '../lib/utils';
import InfoTooltip from './InfoTooltip';

ChartJS.register(
  CategoryScale, LinearScale, PointElement,
  LineElement, BarElement, Title, Tooltip, Legend, Filler
);

function MetricCard({ label, value, unit = '', icon: Icon, color, tooltip }) {
  return (
    <div className="rounded-xl border p-4"
      style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}>
      <div className="flex items-center gap-2 mb-2">
        <div className="w-7 h-7 rounded-md flex items-center justify-center" style={{ background: color + '18' }}>
          <Icon size={14} style={{ color }} />
        </div>
        <span className="text-[11px] font-medium" style={{ color: 'var(--text-tertiary)' }}>
          {label}
          {tooltip && <InfoTooltip text={tooltip} />}
        </span>
      </div>
      <p className="text-[22px] font-bold tabular-nums leading-none" style={{ color: 'var(--text-primary)' }}>
        {value ?? '—'}
        {unit && <span className="text-[12px] font-medium ml-1" style={{ color: 'var(--text-tertiary)' }}>{unit}</span>}
      </p>
    </div>
  );
}

export default function Predictions() {
  const { hours } = useTimeContext();
  const [predictions, setPredictions] = useState([]);
  const [metrics, setMetrics] = useState([]);
  const [backtests, setBacktests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [horizonFilter, setHorizonFilter] = useState('');
  const [modelFilter, setModelFilter] = useState('');
  const [triggering, setTriggering] = useState(false);
  const [triggerMsg, setTriggerMsg] = useState(null);
  const [jobStatus, setJobStatus] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('predictionJob'));
      if (saved && saved.status === 'running' && Date.now() - saved.ts < 15 * 60 * 1000) {
        return 'running';
      }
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
      setTriggerMsg({ type: 'error', text: err.response?.data?.message || 'Failed to trigger prediction. Is the backend running?' });
    } finally {
      setTriggering(false);
    }
  };

  useEffect(() => {
    if (jobStatus !== 'running') return;
    const poll = async () => {
      try {
        const s = await fetchPredictionStatus();
        setJobStatus(s.status);
        persistJob(s.status);
        if (s.status === 'completed') {
          setTriggerMsg({ type: 'success', text: 'Prediction job completed! Refreshing data...' });
          const [p, m, b] = await Promise.all([
            fetchPredictions(null, 200),
            fetchModelMetrics(),
            fetchBacktests({ limit: 500 }),
          ]);
          setPredictions(p);
          setMetrics(m);
          setBacktests(b);
          setTriggerMsg({ type: 'success', text: 'Predictions updated.' });
        }
        if (s.status === 'failed') {
          setTriggerMsg({ type: 'error', text: 'Prediction job failed. Check Spark logs for details.' });
        }
      } catch {
        // ignore polling errors
      }
    };
    poll();
    const id = setInterval(poll, 5000);
    return () => clearInterval(id);
  }, [jobStatus]);

  useEffect(() => {
    setLoading(true);
    Promise.all([
      fetchPredictions(null, 200),
      fetchModelMetrics(),
      fetchBacktests({ limit: 500 }),
    ])
      .then(([p, m, b]) => {
        setPredictions(p);
        setMetrics(m);
        setBacktests(b);
      })
      .catch(console.error)
      .finally(() => setLoading(false));
  }, [hours]);

  const horizons = [...new Set(predictions.map(p => p.horizon_minutes))].sort((a, b) => a - b);
  const models = [...new Set(predictions.map(p => p.model_name))];

  const filteredPredictions = predictions.filter(p => {
    if (horizonFilter && String(p.horizon_minutes) !== horizonFilter) return false;
    if (modelFilter && p.model_name !== modelFilter) return false;
    return true;
  });

  const filteredBacktests = backtests.filter(b => {
    if (horizonFilter && String(b.horizon_minutes) !== horizonFilter) return false;
    if (modelFilter && b.model_name !== modelFilter) return false;
    return true;
  });

  const latestMetrics = metrics.filter(m => {
    if (horizonFilter && String(m.horizon_minutes) !== horizonFilter) return false;
    if (modelFilter && m.model_name !== modelFilter) return false;
    return true;
  });

  const aggMetrics = latestMetrics.length > 0 ? latestMetrics[0] : null;
  const congestionMatches = filteredBacktests.filter(b => b.congestion_match).length;
  const congestionTotal = filteredBacktests.filter(b => b.congestion_match !== null).length;
  const congestionRate = congestionTotal > 0 ? Math.round((congestionMatches / congestionTotal) * 100) : null;

  const predictionChart = {
    labels: [...filteredPredictions].reverse().slice(0, 100).map(p => {
      const t = new Date(p.target_time);
      return t.toLocaleTimeString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    }),
    datasets: [{
      label: 'Predicted Vehicles',
      data: [...filteredPredictions].reverse().slice(0, 100).map(p => p.predicted_vehicle_count),
      borderColor: '#f97316',
      backgroundColor: 'rgba(249,115,22,0.08)',
      borderWidth: 2,
      pointRadius: 2,
      tension: 0.4,
      fill: true,
    }],
  };

  const backtestChart = {
    labels: [...filteredBacktests].reverse().slice(0, 100).map(b => {
      const t = new Date(b.target_time);
      return t.toLocaleTimeString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    }),
    datasets: [
      {
        label: 'Absolute Error',
        data: [...filteredBacktests].reverse().slice(0, 100).map(b => b.absolute_error),
        borderColor: '#dc2626',
        backgroundColor: 'rgba(220,38,38,0.08)',
        borderWidth: 2,
        pointRadius: 2,
        tension: 0.3,
        fill: true,
        type: 'line',
      },
      {
        label: 'Squared Error',
        data: [...filteredBacktests].reverse().slice(0, 100).map(b => Math.sqrt(b.squared_error)),
        backgroundColor: 'rgba(139,92,246,0.25)',
        borderRadius: 3,
        type: 'bar',
      },
    ],
  };

  const chartOpts = buildChartOptions({ plugins: { legend: { display: true } } });

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-[20px] font-semibold" style={{ color: 'var(--text-primary)' }}>Predictions & Backtests</h1>
          <p className="text-[13px] mt-0.5" style={{ color: 'var(--text-tertiary)' }}>
            Spark RandomForest forecasts and model evaluation
          </p>
        </div>
        <button
          onClick={handleTrigger}
          disabled={triggering}
          className="flex items-center gap-1.5 text-[12px] font-medium px-3 py-1.5 rounded-lg border transition disabled:opacity-50"
          style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)', background: 'var(--bg-surface)' }}
          onMouseEnter={e => { if (!triggering) e.currentTarget.style.background = 'var(--bg-base)'; }}
          onMouseLeave={e => e.currentTarget.style.background = 'var(--bg-surface)'}
        >
          {triggering ? (
            <div className="w-3.5 h-3.5 border-2 rounded-full animate-spin" style={{ borderColor: 'var(--accent)', borderTopColor: 'transparent' }} />
          ) : (
            <Play size={13} style={{ color: 'var(--accent)' }} />
          )}
          Run Prediction Now
        </button>
      </div>

      {triggerMsg && (
        <div className="flex items-center gap-2 text-[12px] px-3 py-2 rounded-lg"
          style={{
            background: triggerMsg.type === 'success' ? 'rgba(34,197,94,0.1)' : triggerMsg.type === 'warn' ? 'rgba(245,158,11,0.1)' : 'rgba(220,38,38,0.1)',
            color: triggerMsg.type === 'success' ? 'var(--success)' : triggerMsg.type === 'warn' ? 'var(--warning)' : 'var(--danger)',
          }}>
          {triggerMsg.type === 'success' ? <CheckCircle2 size={14} /> : triggerMsg.type === 'warn' ? <AlertTriangle size={14} /> : <XCircle size={14} />}
          {triggerMsg.text}
        </div>
      )}

      {jobStatus === 'running' && (
        <div className="flex items-center gap-2 text-[12px] px-3 py-2 rounded-lg"
          style={{ background: 'rgba(59,130,246,0.1)', color: '#3b82f6' }}>
          <div className="w-3 h-3 border-2 rounded-full animate-spin" style={{ borderColor: '#3b82f6', borderTopColor: 'transparent' }} />
          Prediction job is running… checking every 5 seconds.
        </div>
      )}

      {/* Filters */}
      <div className="flex flex-wrap gap-2">
        <select
          value={horizonFilter}
          onChange={e => setHorizonFilter(e.target.value)}
          className="text-[12px] rounded-lg border px-3 py-2"
          style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
        >
          <option value="">All horizons</option>
          {horizons.map(h => <option key={h} value={h}>{h} min</option>)}
        </select>
        <select
          value={modelFilter}
          onChange={e => setModelFilter(e.target.value)}
          className="text-[12px] rounded-lg border px-3 py-2"
          style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
        >
          <option value="">All models</option>
          {models.map(m => <option key={m} value={m}>{m}</option>)}
        </select>
      </div>

      {/* Metric cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <MetricCard label="MAE" value={aggMetrics?.mae?.toFixed(2)} unit="veh" icon={Target} color="#f97316"
          tooltip="Mean Absolute Error. Average absolute difference between predicted and actual vehicle counts. Lower is better." />
        <MetricCard label="RMSE" value={aggMetrics?.rmse?.toFixed(2)} unit="veh" icon={Gauge} color="#3b82f6"
          tooltip="Root Mean Square Error. Penalizes large errors more heavily than MAE. Lower is better." />
        <MetricCard label="Baseline MAE" value={aggMetrics?.baseline_mae?.toFixed(2)} unit="veh" icon={Layers} color="#8b5cf6"
          tooltip="MAE of a naive predictor that assumes the next value equals the current value. The model should outperform this." />
        <MetricCard label="Congestion Match" value={congestionRate !== null ? `${congestionRate}%` : '—'} icon={Brain} color="#22c55e"
          tooltip="Percentage of predictions where the congestion level (High/Medium/Low) matches the actual level." />
      </div>

      {/* Training rows */}
      {aggMetrics && (
        <div className="flex flex-wrap gap-3 text-[12px]" style={{ color: 'var(--text-secondary)' }}>
          <span>Model: <strong style={{ color: 'var(--text-primary)' }}>{aggMetrics.model_name}</strong></span>
          <span>Version: <strong style={{ color: 'var(--text-primary)' }}>{aggMetrics.model_version || '—'}</strong></span>
          <span>
            Horizon: <strong style={{ color: 'var(--text-primary)' }}>{aggMetrics.horizon_minutes} min</strong>
            <InfoTooltip text="How far into the future the model predicts. A 15-minute horizon means predicting traffic 15 minutes from now." />
          </span>
          <span>
            Training rows: <strong style={{ color: 'var(--text-primary)' }}>{aggMetrics.num_training_rows?.toLocaleString() || '—'}</strong>
            <InfoTooltip text="Number of historical observations used to train the model." />
          </span>
          <span>
            Test rows: <strong style={{ color: 'var(--text-primary)' }}>{aggMetrics.num_test_rows?.toLocaleString() || '—'}</strong>
            <InfoTooltip text="Number of observations held back for validation after training." />
          </span>
        </div>
      )}

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="rounded-xl border p-5"
          style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}>
          <h2 className="text-[14px] font-semibold mb-4" style={{ color: 'var(--text-primary)' }}>Predicted Vehicle Count</h2>
          {loading ? (
            <div className="flex items-center justify-center h-64">
              <div className="w-6 h-6 border-2 rounded-full animate-spin"
                style={{ borderColor: 'var(--accent)', borderTopColor: 'transparent' }} />
            </div>
          ) : filteredPredictions.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-64 gap-3" style={{ color: 'var(--text-tertiary)' }}>
              <AlertTriangle size={24} className="opacity-30" />
              <p className="text-[13px]">No predictions available yet</p>
              <p className="text-[11px] max-w-xs text-center" style={{ color: 'var(--text-tertiary)' }}>
                Predictions are generated by the Spark CronJob once enough observation data is collected. You can trigger a manual run above.
              </p>
            </div>
          ) : (
            <div style={{ height: '260px' }}>
              <Line data={predictionChart} options={chartOpts} />
            </div>
          )}
        </div>

        <div className="rounded-xl border p-5"
          style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}>
          <h2 className="text-[14px] font-semibold mb-4" style={{ color: 'var(--text-primary)' }}>Backtest Error</h2>
          {loading ? (
            <div className="flex items-center justify-center h-64">
              <div className="w-6 h-6 border-2 rounded-full animate-spin"
                style={{ borderColor: 'var(--accent)', borderTopColor: 'transparent' }} />
            </div>
          ) : filteredBacktests.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-64 gap-2" style={{ color: 'var(--text-tertiary)' }}>
              <AlertTriangle size={24} className="opacity-30" />
              <p className="text-[13px]">No backtests match filters</p>
            </div>
          ) : (
            <div style={{ height: '260px' }}>
              <Bar data={backtestChart} options={chartOpts} />
            </div>
          )}
        </div>
      </div>

      {/* Congestion level table */}
      <div className="rounded-xl border overflow-hidden"
        style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}>
        <div className="px-5 py-3 border-b flex items-center justify-between"
          style={{ borderColor: 'var(--border-subtle)' }}>
          <h2 className="text-[14px] font-semibold" style={{ color: 'var(--text-primary)' }}>Latest Predictions</h2>
          <span className="text-[12px]" style={{ color: 'var(--text-tertiary)' }}>{filteredPredictions.length} rows</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-[12px]">
            <thead>
              <tr style={{ background: 'var(--bg-base)' }}>
                {['Camera', 'Target Time', 'Horizon', 'Predicted', 'Congestion', 'Model'].map(h => (
                  <th key={h} className="px-4 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wider"
                    style={{ color: 'var(--text-tertiary)' }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filteredPredictions.slice(0, 20).map((p, i) => (
                <tr key={`${p.camera_id}-${p.target_time}`} className="border-t transition-colors"
                  style={{ borderColor: 'var(--border-subtle)', background: i % 2 === 0 ? 'var(--bg-surface)' : 'var(--bg-base)' }}
                  onMouseEnter={e => e.currentTarget.style.background = 'var(--bg-base)'}
                  onMouseLeave={e => e.currentTarget.style.background = i % 2 === 0 ? 'var(--bg-surface)' : 'var(--bg-base)'}
                >
                  <td className="px-4 py-2.5 font-medium" style={{ color: 'var(--text-primary)' }}>{p.camera_id}</td>
                  <td className="px-4 py-2.5 tabular-nums" style={{ color: 'var(--text-secondary)' }}>{formatDate(p.target_time)}</td>
                  <td className="px-4 py-2.5 tabular-nums" style={{ color: 'var(--text-secondary)' }}>{p.horizon_minutes}m</td>
                  <td className="px-4 py-2.5 tabular-nums font-semibold" style={{ color: 'var(--text-primary)' }}>
                    {Math.round(p.predicted_vehicle_count)}
                  </td>
                  <td className="px-4 py-2.5">
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full"
                      style={{
                        color: p.predicted_congestion_level === 'high' ? 'var(--danger)' :
                               p.predicted_congestion_level === 'medium' ? 'var(--warning)' :
                               p.predicted_congestion_level === 'low' ? 'var(--success)' : 'var(--text-tertiary)',
                        background: p.predicted_congestion_level === 'high' ? 'rgba(220,38,38,0.12)' :
                                    p.predicted_congestion_level === 'medium' ? 'rgba(245,158,11,0.12)' :
                                    p.predicted_congestion_level === 'low' ? 'rgba(34,197,94,0.12)' : 'var(--bg-base)',
                      }}>
                      {p.predicted_congestion_level || '—'}
                    </span>
                  </td>
                  <td className="px-4 py-2.5" style={{ color: 'var(--text-secondary)' }}>{p.model_name}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
