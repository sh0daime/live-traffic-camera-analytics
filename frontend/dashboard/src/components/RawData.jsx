import { useEffect, useState } from 'react';
import { fetchRawData } from '../api';
import { ChevronLeft, ChevronRight, Database, Filter, Eye, EyeOff, X } from 'lucide-react';

export default function RawData() {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [offset, setOffset] = useState(0);
  const [limit] = useState(25);
  const [cameraFilter, setCameraFilter] = useState('');
  const [expandedId, setExpandedId] = useState(null);
  const [previewUrl, setPreviewUrl] = useState(null);

  const load = () => {
    setLoading(true);
    fetchRawData(cameraFilter || null, limit, offset)
      .then(data => setRows(data))
      .catch(console.error)
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, [offset, cameraFilter]);

  const handleFilter = (e) => {
    e.preventDefault();
    setOffset(0);
    load();
  };

  const cols = [
    { key: 'image', label: 'Image', w: 'w-20' },
    { key: 'id', label: 'ID', w: 'w-16' },
    { key: 'camera_id', label: 'Camera', w: 'w-28' },
    { key: 'region', label: 'Region', w: 'w-24' },
    { key: 'captured_at', label: 'Captured', w: 'w-40' },
    { key: 'total_vehicle_count', label: 'Total', w: 'w-16' },
    { key: 'car_count', label: 'Car', w: 'w-12' },
    { key: 'bus_count', label: 'Bus', w: 'w-12' },
    { key: 'truck_count', label: 'Truck', w: 'w-14' },
    { key: 'model_latency_ms', label: 'YOLO(ms)', w: 'w-20' },
    { key: 'db_latency_ms', label: 'DB(ms)', w: 'w-16' },
  ];

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="bg-white border border-gray-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex items-center space-x-2">
          <Database size={18} className="text-orange-500" />
          <h3 className="text-sm font-semibold text-gray-900">Raw Observations</h3>
          <span className="text-xs text-gray-400">from PostgreSQL traffic_observations</span>
        </div>

        <form onSubmit={handleFilter} className="flex items-center space-x-2">
          <Filter size={14} className="text-gray-400" />
          <input
            type="text"
            placeholder="Filter by camera_id..."
            value={cameraFilter}
            onChange={e => setCameraFilter(e.target.value)}
            className="text-sm border border-gray-200 rounded-lg px-3 py-1.5 w-48 focus:outline-none focus:ring-2 focus:ring-orange-500/20 focus:border-orange-500"
          />
          <button
            type="submit"
            className="text-sm bg-orange-500 text-white px-3 py-1.5 rounded-lg hover:bg-orange-600 transition"
          >
            Filter
          </button>
        </form>
      </div>

      {/* Table */}
      <div className="bg-white border border-gray-200 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-gray-400">Loading...</div>
        ) : rows.length === 0 ? (
          <div className="p-8 text-center text-gray-400">No data found.</div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-gray-100 bg-gray-50">
                    <th className="px-4 py-2 text-gray-500 font-medium w-8"></th>
                    {cols.map(c => (
                      <th key={c.key} className={`px-3 py-2 text-gray-500 font-medium ${c.w}`}>
                        {c.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map(row => (
                    <>
                      <tr
                        key={row.id}
                        className="border-b border-gray-50 hover:bg-gray-50 transition cursor-pointer"
                        onClick={() => setExpandedId(expandedId === row.id ? null : row.id)}
                      >
                        <td className="px-4 py-2">
                          {expandedId === row.id ? (
                            <EyeOff size={14} className="text-orange-500" />
                          ) : (
                            <Eye size={14} className="text-gray-400" />
                          )}
                        </td>
                        {cols.map(c => (
                          <td key={c.key} className="px-3 py-2 text-gray-700 font-mono">
                            {c.key === 'image' ? (
                              row.image_url ? (
                                <img
                                  src={row.image_url}
                                  alt={row.camera_id}
                                  className="w-16 h-10 object-cover rounded border border-gray-200 hover:border-orange-400 transition"
                                  loading="lazy"
                                  onClick={e => { e.stopPropagation(); setPreviewUrl(row.image_url); }}
                                />
                              ) : (
                                <span className="text-gray-300">—</span>
                              )
                            ) : c.key === 'captured_at'
                              ? row[c.key]?.replace('T', ' ').slice(0, 19)
                              : row[c.key] ?? '-'}
                          </td>
                        ))}
                      </tr>
                      {expandedId === row.id && (
                        <tr>
                          <td colSpan={cols.length + 1} className="px-4 py-3 bg-gray-50">
                            <pre className="text-xs text-gray-600 font-mono overflow-x-auto bg-white border border-gray-200 rounded-lg p-3">
                              {JSON.stringify(row, null, 2)}
                            </pre>
                          </td>
                        </tr>
                      )}
                    </>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Pagination */}
            <div className="px-4 py-3 border-t border-gray-100 flex items-center justify-between">
              <button
                onClick={() => setOffset(Math.max(0, offset - limit))}
                disabled={offset === 0}
                className="flex items-center space-x-1 text-sm text-gray-600 hover:text-gray-900 disabled:text-gray-300 disabled:cursor-not-allowed px-3 py-1.5 rounded-lg hover:bg-gray-50 transition"
              >
                <ChevronLeft size={16} />
                <span>Prev</span>
              </button>
              <span className="text-sm text-gray-500">
                Offset {offset} · Limit {limit}
              </span>
              <button
                onClick={() => setOffset(offset + limit)}
                disabled={rows.length < limit}
                className="flex items-center space-x-1 text-sm text-gray-600 hover:text-gray-900 disabled:text-gray-300 disabled:cursor-not-allowed px-3 py-1.5 rounded-lg hover:bg-gray-50 transition"
              >
                <span>Next</span>
                <ChevronRight size={16} />
              </button>
            </div>
          </>
        )}
      </div>

      {/* Image preview modal */}
      {previewUrl && (
        <div
          className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
          onClick={() => setPreviewUrl(null)}
        >
          <div className="relative max-w-4xl max-h-[90vh]">
            <button
              onClick={() => setPreviewUrl(null)}
              className="absolute -top-10 right-0 text-white hover:text-orange-400 transition"
            >
              <X size={24} />
            </button>
            <img
              src={previewUrl}
              alt="Preview"
              className="max-w-full max-h-[85vh] rounded-lg shadow-2xl border border-white/10"
              onClick={e => e.stopPropagation()}
            />
          </div>
        </div>
      )}
    </div>
  );
}
