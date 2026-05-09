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
            borderColor: 'rgb(59, 130, 246)',
            backgroundColor: 'rgba(59, 130, 246, 0.1)',
            fill: true,
            tension: 0.3,
          },
        ],
      });
    }).catch(console.error);
  }, []);

  if (!data) return <p className="text-gray-500">Loading...</p>;

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">24-Hour Trend</h1>
      <div className="bg-white rounded-xl shadow p-4">
        <Line
          data={data}
          options={{
            responsive: true,
            plugins: { legend: { position: 'top' } },
            scales: { y: { beginAtZero: true } },
          }}
        />
      </div>
    </div>
  );
}
