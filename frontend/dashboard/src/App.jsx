import { useState } from 'react';
import Dashboard from './components/Dashboard';
import RegionChart from './components/RegionChart';
import RawData from './components/RawData';
import TrafficMap from './components/TrafficMap';
import {
  LayoutDashboard, TrendingUp, Map, Database, ChevronRight,
  Activity, Wifi, Bell, Settings, Menu, X
} from 'lucide-react';

const NAV = [
  { id: 'overview', label: 'Overview',  icon: LayoutDashboard },
  { id: 'trends',   label: 'Trends',    icon: TrendingUp       },
  { id: 'map',      label: 'Map',       icon: Map              },
  { id: 'raw',      label: 'Raw Data',  icon: Database         },
];

export default function App() {
  const [tab, setTab]       = useState('overview');
  const [open, setOpen]     = useState(false);

  return (
    <div className="flex h-screen bg-[#f6f7f9] overflow-hidden">
      {/* ── Sidebar ─────────────────────────────────────────── */}
      <aside
        className={[
          'flex flex-col shrink-0 bg-white border-r border-[#e8eaed]',
          'transition-all duration-300 ease-out',
          open ? 'w-56' : 'w-56',
          'max-lg:fixed max-lg:inset-y-0 max-lg:z-40',
          open ? 'max-lg:translate-x-0' : 'max-lg:-translate-x-full',
        ].join(' ')}
      >
        {/* Logo */}
        <div className="flex items-center gap-2.5 px-5 h-14 border-b border-[#e8eaed]">
          <div className="w-7 h-7 rounded-md bg-[#f97316] flex items-center justify-center shadow-sm">
            <Activity size={15} className="text-white" strokeWidth={2.5} />
          </div>
          <span className="text-[13px] font-semibold text-[#1a1a2e] tracking-tight">
            TrafficOps
          </span>
          <button
            onClick={() => setOpen(false)}
            className="ml-auto lg:hidden text-[#6b7280] hover:text-[#1a1a2e]"
          >
            <X size={16} />
          </button>
        </div>

        {/* Nav section label */}
        <div className="px-4 pt-5 pb-1">
          <p className="text-[10px] font-semibold uppercase tracking-widest text-[#9ca3af]">
            Analytics
          </p>
        </div>

        {/* Nav items */}
        <nav className="flex-1 px-2 space-y-0.5">
          {NAV.map(({ id, label, icon: Icon }) => {
            const active = tab === id;
            return (
              <button
                key={id}
                onClick={() => { setTab(id); setOpen(false); }}
                className={[
                  'group w-full flex items-center gap-3 px-3 py-2 rounded-lg text-[13px] font-medium',
                  'transition-all duration-150',
                  active
                    ? 'bg-[#fff5ed] text-[#f97316]'
                    : 'text-[#4b5563] hover:bg-[#f9fafb] hover:text-[#1a1a2e]',
                ].join(' ')}
              >
                <Icon
                  size={16}
                  strokeWidth={active ? 2.5 : 2}
                  className={active ? 'text-[#f97316]' : 'text-[#9ca3af] group-hover:text-[#6b7280]'}
                />
                {label}
                {active && (
                  <ChevronRight size={13} className="ml-auto text-[#f97316] opacity-60" />
                )}
              </button>
            );
          })}
        </nav>

        {/* Bottom */}
        <div className="px-4 py-4 border-t border-[#e8eaed] space-y-0.5">
          {[{ icon: Bell, label: 'Alerts' }, { icon: Settings, label: 'Settings' }].map(({ icon: Icon, label }) => (
            <button
              key={label}
              className="w-full flex items-center gap-3 px-3 py-2 rounded-lg text-[13px] font-medium
                         text-[#9ca3af] hover:text-[#4b5563] hover:bg-[#f9fafb] transition-colors"
            >
              <Icon size={15} />
              {label}
            </button>
          ))}
        </div>

        {/* Status pill */}
        <div className="mx-4 mb-4 flex items-center gap-2 px-3 py-2 bg-[#f0fdf4] rounded-lg">
          <span className="relative flex h-2 w-2">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#22c55e] opacity-75" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-[#22c55e]" />
          </span>
          <span className="text-[11px] font-medium text-[#15803d]">All systems operational</span>
        </div>
      </aside>

      {/* Overlay for mobile */}
      {open && (
        <div
          className="fixed inset-0 z-30 bg-black/20 lg:hidden"
          onClick={() => setOpen(false)}
        />
      )}

      {/* ── Main ────────────────────────────────────────────── */}
      <div className="flex flex-col flex-1 min-w-0 overflow-hidden">
        {/* Top bar */}
        <header className="shrink-0 flex items-center gap-4 px-6 h-14 bg-white border-b border-[#e8eaed]">
          <button
            onClick={() => setOpen(true)}
            className="lg:hidden text-[#6b7280] hover:text-[#1a1a2e]"
          >
            <Menu size={18} />
          </button>

          {/* Breadcrumb */}
          <div className="flex items-center gap-1.5 text-[13px]">
            <span className="text-[#9ca3af]">TrafficOps</span>
            <ChevronRight size={12} className="text-[#d1d5db]" />
            <span className="font-medium text-[#1a1a2e]">
              {NAV.find(n => n.id === tab)?.label}
            </span>
          </div>

          <div className="ml-auto flex items-center gap-3">
            <div className="flex items-center gap-1.5 text-[12px] text-[#6b7280]">
              <Wifi size={13} className="text-[#22c55e]" />
              <span>Live</span>
            </div>
            <div className="w-7 h-7 rounded-full bg-[#f97316] flex items-center justify-center">
              <span className="text-[11px] font-semibold text-white">AD</span>
            </div>
          </div>
        </header>

        {/* Page content */}
        <main className="flex-1 overflow-y-auto scrollbar-thin p-6">
          {tab === 'overview' && <Dashboard />}
          {tab === 'trends'   && <RegionChart />}
          {tab === 'map'      && <TrafficMap />}
          {tab === 'raw'      && <RawData />}
        </main>
      </div>
    </div>
  );
}
