import { useEffect, useState } from 'react';
import { Line } from 'react-chartjs-2';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Title,
  Tooltip,
  Legend,
} from 'chart.js';
import { fetchTrends } from '../api';

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, Title, Tooltip, Legend);

export default function RegionChart() {
  const [data, setData] = useState(null);

  useEffect(() => {
    fetchTrends(null, 24).then(rows => {
      const labels = [...new Set(rows.map(r => r.hour))];
      const values = labels.map(lab =>
        rows.filter(r => r.hour === lab).reduce((s, r) => s + r.total_vehicle_count, 0)
      );

      setData({
        labels: labels.map(l => new Date(l).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })),
        datasets: [
          {
            label: 'Total Vehicles',
            data: values,
            borderColor: '#f97316',
            backgroundColor: 'rgba(249, 115, 22, 0.1)',
            fill: true,
            tension: 0.4,
            pointBackgroundColor: '#f97316',
            pointBorderColor: '#f97316',
            pointRadius: 4,
            pointHoverRadius: 6,
          },
        ],
      });
    }).catch(console.error);
  }, []);

  if (!data) return <div className="text-gray-400">Loading...</div>;

  return (
    <div className="space-y-4">
      <div className="bg-white border border-gray-200 rounded-xl p-6">
        <h3 className="text-sm font-semibold text-gray-900 mb-4">24-Hour Traffic Trend</h3>
        <Line
          data={data}
          options={{
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
              legend: {
                display: false,
              },
              tooltip: {
                backgroundColor: '#ffffff',
                titleColor: '#111827',
                bodyColor: '#374151',
                borderColor: '#e5e7eb',
                borderWidth: 1,
                padding: 12,
                displayColors: false,
              },
            },
            scales: {
              x: {
                grid: {
                  color: '#f3f4f6',
                },
                ticks: {
                  color: '#9ca3af',
                },
              },
              y: {
                beginAtZero: true,
                grid: {
                  color: '#f3f4f6',
                },
                ticks: {
                  color: '#9ca3af',
                },
              },
            },
          }}
          height={400}
        />
      </div>
    </div>
  );
}
