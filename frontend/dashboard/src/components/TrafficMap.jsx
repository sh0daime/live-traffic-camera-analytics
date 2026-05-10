import { useEffect, useState } from 'react';
import { MapContainer, TileLayer, Marker, Popup } from 'react-leaflet';
import { fetchCameras } from '../api';
import L from 'leaflet';

import markerIcon from 'leaflet/dist/images/marker-icon.png';
import markerShadow from 'leaflet/dist/images/marker-shadow.png';

let DefaultIcon = L.icon({
  iconUrl: markerIcon,
  shadowUrl: markerShadow,
  iconSize: [25, 41],
  iconAnchor: [12, 41],
});
L.Marker.prototype.options.icon = DefaultIcon;

function getColor(count) {
  if (count == null) return '#6b7280';
  if (count <= 10) return '#10b981';
  if (count <= 30) return '#f59e0b';
  return '#ef4444';
}

export default function TrafficMap() {
  const [cameras, setCameras] = useState([]);

  useEffect(() => {
    fetchCameras().then(setCameras).catch(console.error);
  }, []);

  return (
    <div className="space-y-4">
      <div className="h-[600px] rounded-xl overflow-hidden border border-gray-200">
        <MapContainer
          center={[22.3193, 114.1694]}
          zoom={11}
          scrollWheelZoom={true}
          className="h-full w-full"
        >
          <TileLayer
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          />
          {cameras.map(cam => (
            <Marker
              key={cam.camera_id}
              position={[cam.lat, cam.lng]}
            >
              <Popup>
                <div className="space-y-1 text-sm">
                  <p className="font-bold text-gray-900">{cam.camera_id}</p>
                  <p className="text-gray-600">{cam.description}</p>
                  <p className="text-gray-600">Region: {cam.region}</p>
                  <p className="font-semibold" style={{ color: getColor(cam.latest_count) }}>
                    Latest: {cam.latest_count ?? 'No data'} vehicles
                  </p>
                  <p className="text-xs text-gray-400">
                    {cam.latest_time ? new Date(cam.latest_time).toLocaleString() : ''}
                  </p>
                </div>
              </Popup>
            </Marker>
          ))}
        </MapContainer>
      </div>

      <div className="flex items-center space-x-6 text-sm text-gray-500">
        <div className="flex items-center space-x-2">
          <div className="w-3 h-3 rounded-full bg-emerald-500"></div>
          <span>Low (&le;10)</span>
        </div>
        <div className="flex items-center space-x-2">
          <div className="w-3 h-3 rounded-full bg-amber-500"></div>
          <span>Medium (11-30)</span>
        </div>
        <div className="flex items-center space-x-2">
          <div className="w-3 h-3 rounded-full bg-red-500"></div>
          <span>High (&gt;30)</span>
        </div>
      </div>
    </div>
  );
}
