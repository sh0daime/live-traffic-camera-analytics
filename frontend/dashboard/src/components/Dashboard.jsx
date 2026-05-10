import { useEffect, useState } from 'react';
import { fetchSummary } from '../api';
import { Car, Bus, Truck, Activity, AlertTriangle } from 'lucide-react';

function StatCard({ title, value, icon: Icon, subtitle }) {
  return (
    <div className="bg-white border border-gray-200 rounded-xl p-6 hover:shadow-md transition">
      <div className="flex items-start justify-between">
        <div className="space-y-1">
          <p className="text-sm text-gray-500">{title}</p>
          <p className="text-3xl font-semibold text-gray-900">{value ?? '--'}</p>
          {subtitle && <p className="text-xs text-gray-400">{subtitle}</p>}
        </div>
        <div className="p-2.5 bg-gray-50 rounded-lg">
          <Icon size={20} className="text-gray-500" />
        </div>
      </div>
    </div>
  );
}

export default function Dashboard() {
  const [summary, setSummary] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchSummary()
      .then(data => setSummary(data))
      .catch(console.error)
      .finally(() => setLoading(false));
  }, []);

  const total = summary.reduce((s, r) => s + r.total, 0);
  const avg = summary.length > 0 ? (total / summary.length).toFixed(1) : 0;

  return (
    <div className="space-y-6">
      {/* Demo data alert */}
      <div className="bg-amber-50 border border-amber-200 rounded-lg p-4 flex items-center space-x-3">
        <AlertTriangle size={18} className="text-amber-600" />
        <p className="text-sm text-amber-700">
          Showing demo data. Run <code className="bg-amber-100 px-1.5 py-0.5 rounded text-amber-800">camera_poller.py</code> to populate with real traffic data.
        </p>
      </div>

      {/* Stats Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          title="Total Vehicles"
          value={total.toLocaleString()}
          subtitle="Last 24 hours"
          icon={Activity}
        />
        <StatCard
          title="Active Regions"
          value={summary.length}
          subtitle="Monitoring areas"
          icon={Car}
        />
        <StatCard
          title="Avg per Region"
          value={avg}
          subtitle="Vehicles / region"
          icon={Bus}
        />
        <StatCard
          title="Peak Hour"
          value="--"
          subtitle="Coming soon"
          icon={Truck}
        />
      </div>

      {/* Table */}
      <div className="bg-white border border-gray-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-gray-200">
          <h3 className="text-sm font-semibold text-gray-900">Regional Breakdown</h3>
        </div>

        {loading ? (
          <div className="p-8 text-center text-gray-400">Loading data...</div>
        ) : (
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-gray-100">
                <th className="px-6 py-3 text-gray-500 font-medium">Region</th>
                <th className="px-6 py-3 text-gray-500 font-medium text-right">Total Vehicles</th>
                <th className="px-6 py-3 text-gray-500 font-medium text-right">Average</th>
                <th className="px-6 py-3 text-gray-500 font-medium text-right">Share</th>
              </tr>
            </thead>
            <tbody>
              {summary.map((item) => (
                <tr
                  key={item.region}
                  className="border-b border-gray-50 hover:bg-gray-50 transition"
                >
                  <td className="px-6 py-4 text-gray-900 font-medium">{item.region}</td>
                  <td className="px-6 py-4 text-right text-gray-900">{item.total.toLocaleString()}</td>
                  <td className="px-6 py-4 text-right text-gray-500">{item.average}</td>
                  <td className="px-6 py-4 text-right">
                    <div className="flex items-center justify-end space-x-2">
                      <span className="text-gray-500">
                        {total > 0 ? ((item.total / total) * 100).toFixed(1) : 0}%
                      </span>
                      <div className="w-16 h-1.5 bg-gray-100 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-orange-400 rounded-full"
                          style={{ width: `${total > 0 ? (item.total / total) * 100 : 0}%` }}
                        ></div>
                      </div>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
