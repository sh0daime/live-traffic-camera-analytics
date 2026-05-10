import { useState } from 'react';
import Dashboard from './components/Dashboard';
import TrafficMap from './components/TrafficMap';
import RegionChart from './components/RegionChart';
import { LayoutDashboard, Map, TrendingUp } from 'lucide-react';

function NavItem({ active, onClick, icon: Icon, label }) {
  return (
    <button
      onClick={onClick}
      className={`w-full flex items-center space-x-3 px-4 py-2.5 rounded-lg transition text-sm ${
        active
          ? 'bg-orange-50 text-orange-600 font-medium'
          : 'text-gray-600 hover:bg-gray-50 hover:text-gray-900'
      }`}
    >
      <Icon size={18} />
      <span>{label}</span>
    </button>
  );
}

function NavGroup({ title }) {
  return (
    <p className="px-4 mt-6 mb-2 text-xs font-semibold text-gray-400 uppercase tracking-wider">
      {title}
    </p>
  );
}

export default function App() {
  const [tab, setTab] = useState('dashboard');

  return (
    <div className="min-h-screen bg-white flex">
      {/* Sidebar */}
      <aside className="w-64 bg-white border-r border-gray-200 flex flex-col">
        <div className="p-4 border-b border-gray-200">
          <div className="flex items-center space-x-2">
            <div className="w-8 h-8 bg-orange-500 rounded-md flex items-center justify-center">
              <span className="text-white font-bold text-sm">T</span>
            </div>
            <span className="font-semibold text-gray-900">Traffic Analytics</span>
          </div>
        </div>

        <nav className="flex-1 p-3">
          <NavGroup title="Analytics" />
          <NavItem active={tab === 'dashboard'} onClick={() => setTab('dashboard')} icon={LayoutDashboard} label="Overview" />
          <NavItem active={tab === 'chart'} onClick={() => setTab('chart')} icon={TrendingUp} label="Trends" />
          <NavItem active={tab === 'map'} onClick={() => setTab('map')} icon={Map} label="Map" />
        </nav>
      </aside>

      {/* Main Content */}
      <main className="flex-1 bg-gray-50">
        <header className="bg-white border-b border-gray-200 px-8 py-4">
          <h1 className="text-xl font-semibold text-gray-900">
            {tab === 'dashboard' && 'Overview'}
            {tab === 'chart' && 'Traffic Trends'}
            {tab === 'map' && 'Camera Map'}
          </h1>
        </header>

        <div className="p-8 max-w-7xl">
          {tab === 'dashboard' && <Dashboard />}
          {tab === 'chart' && <RegionChart />}
          {tab === 'map' && <TrafficMap />}
        </div>
      </main>
    </div>
  );
}
