export function getRecommendedGranularity(hours) {
  if (hours <= 6)  return '5min';
  if (hours <= 12) return '15min';
  if (hours <= 24) return '30min';
  return '1h';
}

// Thresholds aligned with seed_predictions.py: Low≤10, Moderate≤25, High≤40, Severe>40
export function trafficColor(count) {
  if (!count && count !== 0) return '#64748b';
  if (count > 40)  return '#dc2626';
  if (count > 25)  return '#f97316';
  if (count > 10)  return '#f59e0b';
  return '#22c55e';
}

export function trafficLabel(count) {
  if (!count && count !== 0) return { label: 'Unknown', color: '#64748b', bg: 'rgba(100,116,139,0.12)' };
  if (count > 40)  return { label: 'Severe',  color: '#dc2626', bg: 'rgba(220,38,38,0.12)' };
  if (count > 25)  return { label: 'High',    color: '#f97316', bg: 'rgba(249,115,22,0.12)' };
  if (count > 10)  return { label: 'Moderate', color: '#f59e0b', bg: 'rgba(245,158,11,0.12)' };
  return                  { label: 'Low',     color: '#22c55e', bg: 'rgba(34,197,94,0.12)' };
}

export function formatDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  return d.toLocaleString(undefined, {
    month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
  });
}

export function formatTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  return d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}

export function useChartTheme() {
  const isDark = document.documentElement.classList.contains('dark');
  return {
    grid: isDark ? '#1e2128' : '#f3f4f6',
    ticks: isDark ? '#5c6069' : '#9ca3af',
    text: isDark ? '#8b8f98' : '#6b7280',
    tooltipBg: isDark ? '#1a1d25' : '#1a1a2e',
    tooltipText: isDark ? '#e8e9ec' : '#f9fafb',
  };
}

export function buildChartOptions(opts = {}) {
  const theme = useChartTheme();
  return {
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
          color: theme.text,
          padding: 16,
        },
      },
      tooltip: {
        backgroundColor: theme.tooltipBg,
        titleColor: theme.tooltipText,
        bodyColor: theme.text,
        padding: 12,
        cornerRadius: 8,
        titleFont: { size: 12, weight: '600', family: 'Inter' },
        bodyFont: { size: 12, family: 'Inter' },
        borderColor: theme.grid,
        borderWidth: 1,
        ...opts.tooltip,
      },
      ...opts.plugins,
    },
    scales: {
      x: {
        grid: { color: theme.grid, drawBorder: false },
        ticks: {
          font: { size: 11, family: 'Inter' },
          color: theme.ticks,
          maxRotation: 0,
          maxTicksLimit: 12,
        },
        border: { display: false },
      },
      y: {
        grid: { color: theme.grid, drawBorder: false },
        ticks: {
          font: { size: 11, family: 'Inter' },
          color: theme.ticks,
          callback: v => typeof v === 'number' ? v.toLocaleString() : v,
        },
        border: { display: false },
      },
    },
    ...opts,
  };
}
