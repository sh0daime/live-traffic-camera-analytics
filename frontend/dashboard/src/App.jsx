import { useState } from 'react';
import Dashboard from './components/Dashboard';
import TrafficMap from './components/TrafficMap';
import RegionChart from './components/RegionChart';
import { LayoutDashboard, Map, TrendingUp } from 'lucide-react';

function TabButton({ active, onClick, icon: Icon, label }) {
  return (
    <button
      onClick={onClick}
      className={`flex items-center space-x-2 px-4 py-2 rounded-lg transition ${
        active ? 'bg-blue-600 text-white' : 'bg-white text-gray-600 hover:bg-gray-100'
      }`}
    >
      <Icon size={18} />
      <span>{label}</span>
    </button>
  );
}

export default function App() {
  const [tab, setTab] = useState('dashboard');

  return (
    <div className="min-h-screen bg-gray-50">
      <header className="bg-white shadow-sm border-b">
        <div className="max-w-7xl mx-auto px-4 py-4">
          <h1 className="text-xl font-bold text-gray-800">Traffic Analytics Dashboard</h1>
        </div>
      </header>

      <div className="max-w-7xl mx-auto px-4 py-4">
        <div className="flex space-x-2 mb-6">
          <TabButton active={tab === 'dashboard'} onClick={() => setTab('dashboard')} icon={LayoutDashboard} label="Overview" />
          <TabButton active={tab === 'chart'} onClick={() => setTab('chart')} icon={TrendingUp} label="Trends" />
          <TabButton active={tab === 'map'} onClick={() => setTab('map')} icon={Map} label="Map" />
        </div>

        {tab === 'dashboard' && <Dashboard />}
        {tab === 'chart' && <RegionChart />}
        {tab === 'map' && <TrafficMap />}
      </div>
    </div>
  );
}
