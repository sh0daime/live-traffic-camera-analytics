import { useEffect, useState } from 'react';
import { MapContainer, TileLayer, CircleMarker, Popup } from 'react-leaflet';
import { fetchCameras, fetchCameraDetail } from '../api';
import { Camera, MapPin, Car, Truck, Bus, Bike, Clock } from 'lucide-react';

function trafficColor(count) {
  if (!count && count !== 0) return '#94a3b8';
  if (count > 150) return '#dc2626';
  if (count > 80)  return '#f97316';
  if (count > 30)  return '#f59e0b';
  return '#22c55e';
}

function trafficLabel(count) {
  if (!count && count !== 0) return { label: 'Unknown', cls: 'bg-[#f1f5f9] text-[#64748b]' };
  if (count > 150) return { label: 'Heavy',    cls: 'bg-[#fef2f2] text-[#dc2626]' };
  if (count > 80)  return { label: 'Moderate', cls: 'bg-[#fff5ed] text-[#f97316]' };
  if (count > 30)  return { label: 'Light',    cls: 'bg-[#fffbeb] text-[#d97706]' };
  return                  { label: 'Free',     cls: 'bg-[#f0fdf4] text-[#15803d]' };
}

function DetailPanel({ camera, onClose }) {
  const [detail, setDetail] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!camera) return;
    setLoading(true);
    fetchCameraDetail(camera.camera_id)
      .then(data => setDetail(data[0] || null))
      .catch(console.error)
      .finally(() => setLoading(false));
  }, [camera?.camera_id]);

  if (!camera) return null;
  const badge = trafficLabel(camera.latest_count);

  return (
    <div className="absolute top-4 right-4 z-[1000] w-72 bg-white rounded-xl border border-[#e8eaed]
                    shadow-xl overflow-hidden">
      <div className="flex items-start justify-between p-4 border-b border-[#f3f4f6]">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <Camera size={13} className="text-[#f97316]" />
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#9ca3af]">
              Camera #{camera.camera_id}
            </span>
          </div>
          <p className="text-[14px] font-semibold text-[#1a1a2e] leading-snug">
            {camera.description || camera.region}
          </p>
          <div className="flex items-center gap-1 mt-1 text-[11px] text-[#9ca3af]">
            <MapPin size={10} />
            {camera.region}
          </div>
        </div>
        <button
          onClick={onClose}
          className="text-[#9ca3af] hover:text-[#6b7280] transition-colors mt-0.5"
        >
          ✕
        </button>
      </div>

      <div className="p-4">
        <div className="flex items-center justify-between mb-4">
          <div>
            <p className="text-[28px] font-bold tabular-nums text-[#1a1a2e] leading-none">
              {camera.latest_count ?? '—'}
            </p>
            <p className="text-[11px] text-[#9ca3af] mt-0.5">vehicles detected</p>
          </div>
          <span className={`px-2.5 py-1 rounded-full text-[11px] font-semibold ${badge.cls}`}>
            {badge.label}
          </span>
        </div>

        {camera.latest_time && (
          <div className="flex items-center gap-1.5 text-[11px] text-[#9ca3af] mb-4">
            <Clock size={10} />
            Last update: {new Date(camera.latest_time).toLocaleString()}
          </div>
        )}

        {loading ? (
          <div className="flex justify-center py-4">
            <div className="w-5 h-5 border-2 border-[#f97316] border-t-transparent rounded-full animate-spin" />
          </div>
        ) : detail ? (
          <div className="grid grid-cols-2 gap-2">
            {[
              { icon: Car,   label: 'Cars',        val: detail.car_count },
              { icon: Bike,  label: 'Motorcycles', val: detail.motorcycle_count },
              { icon: Truck, label: 'Trucks',      val: detail.truck_count },
              { icon: Bus,   label: 'Buses',       val: detail.bus_count },
            ].map(({ icon: Icon, label, val }) => (
              <div key={label} className="bg-[#f9fafb] rounded-lg p-2.5">
                <div className="flex items-center gap-1.5 mb-1">
                  <Icon size={11} className="text-[#9ca3af]" />
                  <span className="text-[10px] text-[#9ca3af] font-medium">{label}</span>
                </div>
                <p className="text-[16px] font-semibold tabular-nums text-[#1a1a2e]">
                  {val ?? '—'}
                </p>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-[12px] text-[#9ca3af] text-center py-2">No recent detail data</p>
        )}
      </div>
    </div>
  );
}

export default function TrafficMap() {
  const [cameras, setCameras]     = useState([]);
  const [selected, setSelected]   = useState(null);
  const [loading, setLoading]     = useState(true);

  useEffect(() => {
    fetchCameras()
      .then(data => setCameras(data))
      .catch(console.error)
      .finally(() => setLoading(false));
  }, []);

  const center = cameras.length > 0
    ? [
        cameras.reduce((s, c) => s + c.lat, 0) / cameras.length,
        cameras.reduce((s, c) => s + c.lng, 0) / cameras.length,
      ]
    : [22.3193, 114.1694];

  const heavy   = cameras.filter(c => (c.latest_count || 0) > 150).length;
  const moderate = cameras.filter(c => (c.latest_count || 0) > 80 && (c.latest_count || 0) <= 150).length;
  const light   = cameras.length - heavy - moderate;

  return (
    <div>
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-[20px] font-semibold text-[#1a1a2e]">Camera Map</h1>
          <p className="text-[13px] text-[#9ca3af] mt-0.5">
            Live traffic density across {cameras.length} cameras
          </p>
        </div>
      </div>

      {/* Legend + summary */}
      <div className="flex flex-wrap gap-3 mb-4">
        {[
          { color: '#dc2626', label: 'Heavy',    count: heavy    },
          { color: '#f97316', label: 'Moderate', count: moderate },
          { color: '#22c55e', label: 'Light',    count: light    },
        ].map(({ color, label, count }) => (
          <div key={label}
               className="flex items-center gap-2 bg-white border border-[#e8eaed] rounded-lg px-3 py-2">
            <span className="w-2.5 h-2.5 rounded-full" style={{ background: color }} />
            <span className="text-[12px] text-[#6b7280]">{label}</span>
            <span className="text-[13px] font-semibold text-[#1a1a2e] tabular-nums">{count}</span>
          </div>
        ))}
      </div>

      {/* Map */}
      <div className="relative bg-white rounded-xl border border-[#e8eaed] overflow-hidden" style={{ height: 'calc(100vh - 280px)', minHeight: 420 }}>
        {loading ? (
          <div className="flex items-center justify-center h-full">
            <div className="w-6 h-6 border-2 border-[#f97316] border-t-transparent rounded-full animate-spin" />
          </div>
        ) : (
          <>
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
              {cameras.map(cam => (
                <CircleMarker
                  key={cam.camera_id}
                  center={[cam.lat, cam.lng]}
                  radius={selected?.camera_id === cam.camera_id ? 12 : 9}
                  pathOptions={{
                    color: '#fff',
                    weight: 2,
                    fillColor: trafficColor(cam.latest_count),
                    fillOpacity: 0.9,
                  }}
                  eventHandlers={{ click: () => setSelected(cam) }}
                >
                  <Popup>
                    <div className="text-[12px]">
                      <strong>{cam.description || cam.region}</strong>
                      <br />
                      Count: {cam.latest_count ?? '—'}
                    </div>
                  </Popup>
                </CircleMarker>
              ))}
            </MapContainer>

            <DetailPanel
              camera={selected}
              onClose={() => setSelected(null)}
            />
          </>
        )}
      </div>
    </div>
  );
}
