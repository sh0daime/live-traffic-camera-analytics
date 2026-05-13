import { useState, useEffect, useCallback, createContext, useContext } from 'react';
import { Routes, Route, useLocation, useNavigate, Navigate } from 'react-router-dom';
import {
  LayoutDashboard, TrendingUp, Map, Database, ChevronRight,
  Activity, Wifi, Bell, Settings, Menu, X, Moon, Sun,
  Timer, Stethoscope, ArrowLeft, ChevronDown
} from 'lucide-react';
import Dashboard from './components/Dashboard';
import RegionChart from './components/RegionChart';
import TrafficMap from './components/TrafficMap';
import RawData from './components/RawData';
import CameraDetail from './components/CameraDetail';
import Predictions from './components/Predictions';
import SystemHealth from './components/SystemHealth';
import ErrorBoundary from './components/ErrorBoundary';

export const TimeContext = createContext({ hours: 24, setHours: () => {} });
export const ThemeContext = createContext({ dark: false, toggle: () => {} });

const NAV = [
  { id: '',        label: 'Overview',     icon: LayoutDashboard },
  { id: 'trends',  label: 'Trends',       icon: TrendingUp       },
  { id: 'map',     label: 'Map',          icon: Map              },
  { id: 'predictions', label: 'Predictions', icon: Timer       },
  { id: 'raw',     label: 'Raw Data',     icon: Database         },
  { id: 'health',  label: 'System Health',icon: Stethoscope      },
];

const HOURS_OPT = [
  { value: 6, label: '6h' },
  { value: 12, label: '12h' },
  { value: 24, label: '24h' },
  { value: 48, label: '48h' },
  { value: 168, label: '7d' },
];

function useTimeContext() { return useContext(TimeContext); }
function useThemeContext() { return useContext(ThemeContext); }
export { useTimeContext, useThemeContext };

export default function App() {
  const [dark, setDark] = useState(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('theme') === 'dark' ||
        (!localStorage.getItem('theme') && window.matchMedia('(prefers-color-scheme: dark)').matches);
    }
    return false;
  });
  const [hours, setHours] = useState(() => {
    const saved = localStorage.getItem('timeHours');
    return saved ? parseInt(saved, 10) : 24;
  });
  const [open, setOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    const root = document.documentElement;
    if (dark) root.classList.add('dark');
    else root.classList.remove('dark');
    localStorage.setItem('theme', dark ? 'dark' : 'light');
  }, [dark]);

  useEffect(() => {
    localStorage.setItem('timeHours', String(hours));
  }, [hours]);

  const toggleDark = useCallback(() => setDark(d => !d), []);

  const isCameraDetail = location.pathname.startsWith('/camera/');
  const activeTab = isCameraDetail ? '' : location.pathname.replace('/', '') || '';

  return (
    <ThemeContext.Provider value={{ dark, toggle: toggleDark }}>
      <TimeContext.Provider value={{ hours, setHours }}>
        <div className="flex h-screen overflow-hidden" style={{ background: 'var(--bg-base)', color: 'var(--text-primary)' }}>
          {/* Sidebar */}
          <aside
            className={[
              'flex flex-col shrink-0 border-r transition-all duration-300 ease-out',
              'w-60',
              'max-lg:fixed max-lg:inset-y-0 max-lg:z-40',
              open ? 'max-lg:translate-x-0' : 'max-lg:-translate-x-full',
            ].join(' ')}
            style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
          >
            {/* Logo */}
            <div className="flex items-center gap-2.5 px-5 h-14 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
              <div className="w-7 h-7 rounded-md flex items-center justify-center shadow-sm" style={{ background: 'var(--accent)' }}>
                <Activity size={15} className="text-white" strokeWidth={2.5} />
              </div>
              <span className="text-[13px] font-semibold tracking-tight" style={{ color: 'var(--text-primary)' }}>
                TrafficOps
              </span>
              <button
                onClick={() => setOpen(false)}
                className="ml-auto lg:hidden"
                style={{ color: 'var(--text-tertiary)' }}
              >
                <X size={16} />
              </button>
            </div>

            <div className="px-4 pt-5 pb-1">
              <p className="text-[10px] font-semibold uppercase tracking-widest" style={{ color: 'var(--text-tertiary)' }}>
                Analytics
              </p>
            </div>

            <nav className="flex-1 px-2 space-y-0.5">
              {NAV.map(({ id, label, icon: Icon }) => {
                const active = activeTab === id;
                return (
                  <button
                    key={id}
                    onClick={() => { navigate('/' + id); setOpen(false); }}
                    className={[
                      'group w-full flex items-center gap-3 px-3 py-2 rounded-lg text-[13px] font-medium',
                      'transition-all duration-150',
                    ].join(' ')}
                    style={active
                      ? { background: 'var(--accent-soft)', color: 'var(--accent)' }
                      : { color: 'var(--text-secondary)' }
                    }
                    onMouseEnter={e => { if (!active) e.currentTarget.style.background = 'var(--bg-base)'; }}
                    onMouseLeave={e => { if (!active) e.currentTarget.style.background = 'transparent'; }}
                  >
                    <Icon
                      size={16}
                      strokeWidth={active ? 2.5 : 2}
                      style={{ color: active ? 'var(--accent)' : 'var(--text-tertiary)' }}
                    />
                    {label}
                    {active && (
                      <ChevronRight size={13} className="ml-auto opacity-60" style={{ color: 'var(--accent)' }} />
                    )}
                  </button>
                );
              })}
            </nav>

            <div className="px-4 py-4 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
              <button
                className="w-full flex items-center gap-3 px-3 py-2 rounded-lg text-[13px] font-medium transition-colors"
                style={{ color: 'var(--text-tertiary)' }}
                onMouseEnter={e => e.currentTarget.style.background = 'var(--bg-base)'}
                onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
              >
                <Bell size={15} />
                Alerts
              </button>
              <button
                className="w-full flex items-center gap-3 px-3 py-2 rounded-lg text-[13px] font-medium transition-colors"
                style={{ color: 'var(--text-tertiary)' }}
                onMouseEnter={e => e.currentTarget.style.background = 'var(--bg-base)'}
                onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
              >
                <Settings size={15} />
                Settings
              </button>
            </div>

            <div className="mx-4 mb-4 flex items-center gap-2 px-3 py-2 rounded-lg"
              style={{ background: dark ? 'rgba(34,197,94,0.1)' : '#f0fdf4' }}>
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full opacity-75"
                  style={{ background: 'var(--success)' }} />
                <span className="relative inline-flex h-2 w-2 rounded-full" style={{ background: 'var(--success)' }} />
              </span>
              <span className="text-[11px] font-medium" style={{ color: 'var(--success)' }}>All systems operational</span>
            </div>
          </aside>

          {/* Overlay for mobile */}
          {open && (
            <div
              className="fixed inset-0 z-30 bg-black/40 lg:hidden"
              onClick={() => setOpen(false)}
            />
          )}

          {/* Main */}
          <div className="flex flex-col flex-1 min-w-0 overflow-hidden">
            {/* Top bar */}
            <header className="shrink-0 flex items-center gap-4 px-6 h-14 border-b"
              style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}>
              <button
                onClick={() => setOpen(true)}
                className="lg:hidden"
                style={{ color: 'var(--text-secondary)' }}
              >
                <Menu size={18} />
              </button>

              {isCameraDetail && (
                <button
                  onClick={() => navigate(-1)}
                  className="flex items-center gap-1 text-[13px] font-medium transition-colors"
                  style={{ color: 'var(--text-tertiary)' }}
                  onMouseEnter={e => e.currentTarget.style.color = 'var(--text-primary)'}
                  onMouseLeave={e => e.currentTarget.style.color = 'var(--text-tertiary)'}
                >
                  <ArrowLeft size={14} />
                  Back
                </button>
              )}

              <div className="flex items-center gap-1.5 text-[13px]">
                <span style={{ color: 'var(--text-tertiary)' }}>TrafficOps</span>
                <ChevronRight size={12} style={{ color: 'var(--text-tertiary)' }} />
                <span className="font-medium" style={{ color: 'var(--text-primary)' }}>
                  {isCameraDetail ? 'Camera Detail' : (NAV.find(n => n.id === activeTab)?.label || 'Overview')}
                </span>
              </div>

              <div className="ml-auto flex items-center gap-3">
                {/* Global time filter */}
                <div className="hidden sm:flex items-center gap-0.5 rounded-lg p-0.5 border"
                  style={{ background: 'var(--bg-base)', borderColor: 'var(--border-subtle)' }}>
                  {HOURS_OPT.map(h => (
                    <button
                      key={h.value}
                      onClick={() => setHours(h.value)}
                      className="px-2.5 py-1 text-[11px] font-semibold rounded-md transition-all"
                      style={hours === h.value
                        ? { background: 'var(--accent)', color: '#fff' }
                        : { color: 'var(--text-secondary)' }
                      }
                    >
                      {h.label}
                    </button>
                  ))}
                </div>

                {/* Mobile time filter dropdown */}
                <div className="sm:hidden relative">
                  <select
                    value={hours}
                    onChange={e => setHours(Number(e.target.value))}
                    className="text-[11px] font-semibold rounded-md border px-2 py-1 appearance-none pr-6"
                    style={{ background: 'var(--bg-base)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
                  >
                    {HOURS_OPT.map(h => (
                      <option key={h.value} value={h.value}>{h.label}</option>
                    ))}
                  </select>
                  <ChevronDown size={12} className="absolute right-1.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    style={{ color: 'var(--text-tertiary)' }} />
                </div>

                <div className="flex items-center gap-1.5 text-[12px]" style={{ color: 'var(--text-secondary)' }}>
                  <Wifi size={13} style={{ color: 'var(--success)' }} />
                  <span className="hidden sm:inline">Live</span>
                </div>

                <button
                  onClick={toggleDark}
                  className="w-8 h-8 rounded-lg flex items-center justify-center border transition-colors"
                  style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
                  title="Toggle theme"
                >
                  {dark ? <Sun size={14} /> : <Moon size={14} />}
                </button>

                <div className="w-7 h-7 rounded-full flex items-center justify-center"
                  style={{ background: 'var(--accent)' }}>
                  <span className="text-[11px] font-semibold text-white">AD</span>
                </div>
              </div>
            </header>

            {/* Page content */}
            <main className="flex-1 overflow-y-auto scrollbar-thin p-6">
              <ErrorBoundary>
                <Routes>
                  <Route path="/" element={<Dashboard />} />
                  <Route path="/trends" element={<RegionChart />} />
                  <Route path="/map" element={<TrafficMap />} />
                  <Route path="/predictions" element={<Predictions />} />
                  <Route path="/raw" element={<RawData />} />
                  <Route path="/health" element={<SystemHealth />} />
                  <Route path="/camera/:cameraId" element={<CameraDetail />} />
                  <Route path="*" element={<Navigate to="/" replace />} />
                </Routes>
              </ErrorBoundary>
            </main>
          </div>
        </div>
      </TimeContext.Provider>
    </ThemeContext.Provider>
  );
}
