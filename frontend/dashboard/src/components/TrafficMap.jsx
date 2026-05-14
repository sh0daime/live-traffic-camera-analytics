import { useEffect, useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { MapContainer, TileLayer, CircleMarker, Popup } from 'react-leaflet';
import { fetchCameras, fetchRegions, fetchDistricts } from '../api';
import { Camera, MapPin, Car, Truck, Bus, Bike, Clock, Filter, Eye, Navigation } from 'lucide-react';
import { trafficColor, trafficLabel } from '../lib/utils';

export default function TrafficMap() {
  const [cameras, setCameras] = useState([]);
  const [totalCameras, setTotalCameras] = useState(0);
  const [regions, setRegions] = useState([]);
  const [districts, setDistricts] = useState([]);
  const [selectedRegion, setSelectedRegion] = useState('');
  const [selectedDistrict, setSelectedDistrict] = useState('');
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();

  useEffect(() => {
    fetchRegions().then(setRegions).catch(console.error);
  }, []);

  useEffect(() => {
    fetchDistricts(selectedRegion || undefined).then(setDistricts).catch(console.error);
    setSelectedDistrict('');
  }, [selectedRegion]);

  useEffect(() => {
    setLoading(true);
    const params = {};
    if (selectedRegion) params.region = selectedRegion;
    if (selectedDistrict) params.district = selectedDistrict;
    Promise.all([
      fetchCameras({ ...params, active_only: true }),
      fetchCameras(params),
    ])
      .then(([active, all]) => {
        setCameras(active);
        setTotalCameras(all.length);
      })
      .catch(console.error)
      .finally(() => setLoading(false));
  }, [selectedRegion, selectedDistrict]);

  const center = useMemo(() => {
    if (cameras.length === 0) return [22.3193, 114.1694];
    return [
      cameras.reduce((s, c) => s + c.lat, 0) / cameras.length,
      cameras.reduce((s, c) => s + c.lng, 0) / cameras.length,
    ];
  }, [cameras]);

  const severe = cameras.filter(c => (c.latest_count || 0) > 40).length;
  const high = cameras.filter(c => (c.latest_count || 0) > 25 && (c.latest_count || 0) <= 40).length;
  const moderate = cameras.filter(c => (c.latest_count || 0) > 10 && (c.latest_count || 0) <= 25).length;
  const low = cameras.filter(c => (c.latest_count || 0) <= 10).length;

  return (
    <div>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
        <div>
          <h1 className="text-[20px] font-semibold" style={{ color: 'var(--text-primary)' }}>Camera Map</h1>
          <p className="text-[13px] mt-0.5" style={{ color: 'var(--text-tertiary)' }}>
            {cameras.length} active cameras with live data
            {totalCameras > cameras.length && (
              <span> · {totalCameras} total in system</span>
            )}
          </p>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <div className="flex items-center gap-1.5 px-3 py-2 rounded-lg border text-[12px]"
          style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}>
          <Filter size={13} />
          <span>Filters</span>
        </div>
        <select
          value={selectedRegion}
          onChange={e => setSelectedRegion(e.target.value)}
          className="text-[12px] rounded-lg border px-3 py-2 focus:outline-none focus:ring-2 focus:ring-orange-500/20"
          style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
        >
          <option value="">All regions</option>
          {regions.map(r => <option key={r} value={r}>{r}</option>)}
        </select>
        <select
          value={selectedDistrict}
          onChange={e => setSelectedDistrict(e.target.value)}
          className="text-[12px] rounded-lg border px-3 py-2 focus:outline-none focus:ring-2 focus:ring-orange-500/20"
          style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
        >
          <option value="">All districts</option>
          {districts.map(d => <option key={d} value={d}>{d}</option>)}
        </select>

        {totalCameras > cameras.length && (
          <span className="text-[11px] font-medium px-2 py-1 rounded-full"
            style={{ background: 'rgba(34,197,94,0.12)', color: 'var(--success)' }}>
            {totalCameras - cameras.length} standby
          </span>
        )}
      </div>

      {/* Legend */}
      <div className="flex flex-wrap gap-2 mb-4">
        {[
          { color: '#dc2626', label: 'Severe',  count: severe },
          { color: '#f97316', label: 'High',    count: high },
          { color: '#f59e0b', label: 'Moderate', count: moderate },
          { color: '#22c55e', label: 'Low',     count: low },
        ].map(({ color, label, count }) => (
          <div key={label}
               className="flex items-center gap-2 rounded-lg px-3 py-1.5 border text-[12px]"
               style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}>
            <span className="w-2.5 h-2.5 rounded-full" style={{ background: color }} />
            <span style={{ color: 'var(--text-secondary)' }}>{label}</span>
            <span className="font-semibold tabular-nums" style={{ color: 'var(--text-primary)' }}>{count}</span>
          </div>
        ))}
      </div>

      {/* Map */}
      <div className="relative rounded-xl border overflow-hidden"
        style={{ height: 'calc(100vh - 280px)', minHeight: 420, borderColor: 'var(--border-subtle)' }}>
        {loading ? (
          <div className="flex items-center justify-center h-full">
            <div className="w-6 h-6 border-2 rounded-full animate-spin"
              style={{ borderColor: 'var(--accent)', borderTopColor: 'transparent' }} />
          </div>
        ) : (
          <MapContainer
            center={center}
            zoom={12}
            style={{ height: '100%', width: '100%' }}
            zoomControl={true}
          >
            <TileLayer
              url="https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png"
              attribution='&copy; <a href="https://carto.com/">CARTO</a>'
            />
            {cameras.map(cam => {
              const badge = trafficLabel(cam.latest_count);
              return (
                <CircleMarker
                  key={cam.camera_id}
                  center={[cam.lat, cam.lng]}
                  radius={cam.is_active === false ? 6 : 9}
                  pathOptions={{
                    color: cam.is_active === false ? '#64748b' : '#fff',
                    weight: cam.is_active === false ? 1 : 2,
                    fillColor: cam.is_active === false ? '#334155' : trafficColor(cam.latest_count),
                    fillOpacity: cam.is_active === false ? 0.5 : 0.9,
                    dashArray: cam.is_active === false ? '4,4' : null,
                  }}
                >
                  <Popup>
                    <div className="min-w-[220px]">
                      <div className="flex items-start justify-between mb-2">
                        <div>
                          <div className="flex items-center gap-1.5 mb-0.5">
                            <Camera size={12} style={{ color: 'var(--accent)' }} />
                            <span className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-tertiary)' }}>
                              {cam.camera_id}
                            </span>
                            {cam.is_active === false && (
                              <span className="text-[9px] font-bold px-1 py-0.5 rounded bg-gray-200 text-gray-600">INACTIVE</span>
                            )}
                          </div>
                          <p className="text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                            {cam.description || cam.region}
                          </p>
                          <div className="flex items-center gap-1 mt-0.5 text-[11px]" style={{ color: 'var(--text-tertiary)' }}>
                            <MapPin size={10} />
                            {cam.district ? `${cam.region} / ${cam.district}` : cam.region}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center justify-between mb-3">
                        <div>
                          <p className="text-[22px] font-bold tabular-nums leading-none" style={{ color: 'var(--text-primary)' }}>
                            {cam.latest_count ?? '—'}
                          </p>
                          <p className="text-[10px] mt-0.5" style={{ color: 'var(--text-tertiary)' }}>vehicles detected</p>
                        </div>
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold"
                          style={{ color: badge.color, background: badge.bg }}>
                          {badge.label}
                        </span>
                      </div>

                      {cam.latest_time && (
                        <div className="flex items-center gap-1.5 text-[10px] mb-3" style={{ color: 'var(--text-tertiary)' }}>
                          <Clock size={10} />
                          {new Date(cam.latest_time).toLocaleString()}
                        </div>
                      )}

                      <button
                        onClick={() => navigate(`/camera/${cam.camera_id}`)}
                        className="w-full flex items-center justify-center gap-1.5 text-[11px] font-semibold rounded-lg py-1.5 transition-colors"
                        style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
                      >
                        <Eye size={12} />
                        View Detail
                      </button>
                    </div>
                  </Popup>
                </CircleMarker>
              );
            })}
          </MapContainer>
        )}
      </div>
    </div>
  );
}
