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
  if (count == null) return 'gray';
  if (count <= 10) return 'green';
  if (count <= 30) return 'orange';
  return 'red';
}

export default function TrafficMap() {
  const [cameras, setCameras] = useState([]);

  useEffect(() => {
    fetchCameras().then(setCameras).catch(console.error);
  }, []);

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">Camera Map</h1>
      <div className="h-[600px] rounded-xl overflow-hidden shadow">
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
                <div className="space-y-1">
                  <p className="font-bold">{cam.camera_id}</p>
                  <p className="text-sm text-gray-600">{cam.description}</p>
                  <p className="text-sm">Region: {cam.region}</p>
                  <p className="text-sm font-semibold" style={{ color: getColor(cam.latest_count) }}>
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
    </div>
  );
}
