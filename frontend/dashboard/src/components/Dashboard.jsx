import { useEffect, useState } from 'react';
import { fetchSummary } from '../api';
import { Car, Bus, Truck, Bike, Activity } from 'lucide-react';

function StatCard({ title, value, icon: Icon, color }) {
  return (
    <div className="bg-white rounded-xl shadow p-6 flex items-center space-x-4">
      <div className={`p-3 rounded-full ${color} text-white`}>
        <Icon size={24} />
      </div>
      <div>
        <p className="text-sm text-gray-500">{title}</p>
        <p className="text-2xl font-bold">{value ?? '--'}</p>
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

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">Traffic Overview (Last 24h)</h1>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard title="Total Vehicles" value={total} icon={Activity} color="bg-blue-500" />
        <StatCard title="Regions" value={summary.length} icon={Car} color="bg-green-500" />
        <StatCard title="Avg Traffic" value="--" icon={Bus} color="bg-yellow-500" />
        <StatCard title="Active Cameras" value="--" icon={Truck} color="bg-red-500" />
      </div>

      {loading && <p className="text-gray-500">Loading...</p>}

      <div className="bg-white rounded-xl shadow overflow-hidden">
        <table className="w-full text-left">
          <thead className="bg-gray-100">
            <tr>
              <th className="p-4">Region</th>
              <th className="p-4">Total Vehicles</th>
              <th className="p-4">Average</th>
            </tr>
          </thead>
          <tbody>
            {summary.map(item => (
              <tr key={item.region} className="border-t">
                <td className="p-4">{item.region}</td>
                <td className="p-4 font-semibold">{item.total}</td>
                <td className="p-4">{item.average}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
