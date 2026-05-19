import { useEffect, useState, useCallback, Fragment } from 'react';
import { useTimeContext } from '../App';
import { fetchRawData, exportRawDataCsv, fetchRegions, fetchDistricts } from '../api';
import { ChevronLeft, ChevronRight, Database, Filter, Eye, EyeOff, X, Download, ArrowUpDown, ArrowUp, ArrowDown } from 'lucide-react';
import { formatDate } from '../lib/utils';

/** Thumbnail/preview URL: MinIO snapshot only. Live `image_url` feeds change ~every 2min so they are wrong for historical rows. */
function snapshotImageUrl(row) {
  return row.snapshot_stored && row.snapshot_url ? row.snapshot_url : null;
}

const COLS = [
  { key: 'image', label: 'Image', sortable: false },
  { key: 'id', label: 'ID', sortable: true },
  { key: 'camera_id', label: 'Camera', sortable: true },
  { key: 'region', label: 'Region', sortable: true },
  { key: 'captured_at', label: 'Captured', sortable: true },
  { key: 'total_vehicle_count', label: 'Total', sortable: true },
  { key: 'car_count', label: 'Car', sortable: true },
  { key: 'bus_count', label: 'Bus', sortable: true },
  { key: 'truck_count', label: 'Truck', sortable: true },
  { key: 'model_latency_ms', label: 'YOLO(ms)', sortable: true },
  { key: 'db_latency_ms', label: 'DB(ms)', sortable: true },
  { key: 'snapshot_stored', label: 'Snapshot', sortable: true },
];

export default function RawData() {
  const { hours } = useTimeContext();
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [offset, setOffset] = useState(0);
  const [limit] = useState(25);
  const [cameraFilter, setCameraFilter] = useState('');
  const [regionFilter, setRegionFilter] = useState('');
  const [districtFilter, setDistrictFilter] = useState('');
  const [districts, setDistricts] = useState([]);
  const [startTime, setStartTime] = useState('');
  const [endTime, setEndTime] = useState('');
  const [expandedId, setExpandedId] = useState(null);
  const [previewUrl, setPreviewUrl] = useState(null);
  const [regions, setRegions] = useState([]);
  const [sortKey, setSortKey] = useState('captured_at');
  const [sortDir, setSortDir] = useState('desc');

  useEffect(() => {
    fetchRegions().then(setRegions).catch(console.error);
  }, []);

  useEffect(() => {
    fetchDistricts(regionFilter || undefined).then(setDistricts).catch(console.error);
    setDistrictFilter('');
  }, [regionFilter]);

  const load = useCallback(() => {
    setLoading(true);
    const params = { limit, offset };
    if (cameraFilter) params.camera_id = cameraFilter;
    if (regionFilter) params.region = regionFilter;
    if (districtFilter) params.district = districtFilter;
    if (startTime) params.start_time = new Date(startTime).toISOString();
    if (endTime) params.end_time = new Date(endTime).toISOString();
    fetchRawData(params)
      .then(data => setRows(data))
      .catch(console.error)
      .finally(() => setLoading(false));
  }, [offset, limit, cameraFilter, regionFilter, districtFilter, startTime, endTime]);

  useEffect(() => {
    load();
  }, [load]);

  const handleFilter = (e) => {
    e.preventDefault();
    setOffset(0);
    load();
  };

  const handleExport = async () => {
    const params = {};
    if (cameraFilter) params.camera_id = cameraFilter;
    if (regionFilter) params.region = regionFilter;
    if (districtFilter) params.district = districtFilter;
    if (startTime) params.start_time = new Date(startTime).toISOString();
    if (endTime) params.end_time = new Date(endTime).toISOString();
    const blob = await exportRawDataCsv(params);
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'traffic_observations.csv';
    a.click();
    window.URL.revokeObjectURL(url);
  };

  const handleSort = (key) => {
    if (!COLS.find(c => c.key === key)?.sortable) return;
    if (sortKey === key) {
      setSortDir(d => d === 'asc' ? 'desc' : 'asc');
    } else {
      setSortKey(key);
      setSortDir('desc');
    }
  };

  const sortedRows = [...rows].sort((a, b) => {
    const av = a[sortKey];
    const bv = b[sortKey];
    if (av == null && bv == null) return 0;
    if (av == null) return sortDir === 'asc' ? -1 : 1;
    if (bv == null) return sortDir === 'asc' ? 1 : -1;
    if (typeof av === 'number' && typeof bv === 'number') {
      return sortDir === 'asc' ? av - bv : bv - av;
    }
    return sortDir === 'asc' ? String(av).localeCompare(String(bv)) : String(bv).localeCompare(String(av));
  });

  const SortIcon = ({ colKey }) => {
    if (sortKey !== colKey) return <ArrowUpDown size={11} className="opacity-30" />;
    return sortDir === 'asc' ? <ArrowUp size={11} /> : <ArrowDown size={11} />;
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="rounded-xl border p-4 flex flex-col gap-3"
        style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Database size={18} style={{ color: 'var(--accent)' }} />
            <h3 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Raw Observations</h3>
            <span className="text-xs" style={{ color: 'var(--text-tertiary)' }}>from PostgreSQL</span>
          </div>
          <button
            onClick={handleExport}
            className="flex items-center gap-1.5 text-[12px] font-semibold px-3 py-1.5 rounded-lg transition-colors"
            style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
          >
            <Download size={13} />
            Export CSV
          </button>
        </div>

        <form onSubmit={handleFilter} className="flex flex-wrap items-end gap-2">
          <div className="flex items-center gap-1.5">
            <Filter size={13} style={{ color: 'var(--text-tertiary)' }} />
            <input
              type="text"
              placeholder="Camera ID..."
              value={cameraFilter}
              onChange={e => setCameraFilter(e.target.value)}
              className="text-sm border rounded-lg px-3 py-1.5 w-40 focus:outline-none focus:ring-2 focus:ring-orange-500/20"
              style={{ background: 'var(--bg-base)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
            />
          </div>
          <select
            value={regionFilter}
            onChange={e => setRegionFilter(e.target.value)}
            className="text-sm border rounded-lg px-3 py-1.5 focus:outline-none focus:ring-2 focus:ring-orange-500/20"
            style={{ background: 'var(--bg-base)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
          >
            <option value="">All regions</option>
            {regions.map(r => <option key={r} value={r}>{r}</option>)}
          </select>
          <select
            value={districtFilter}
            onChange={e => setDistrictFilter(e.target.value)}
            className="text-sm border rounded-lg px-3 py-1.5 focus:outline-none focus:ring-2 focus:ring-orange-500/20"
            style={{ background: 'var(--bg-base)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
          >
            <option value="">All districts</option>
            {districts.map(d => <option key={d} value={d}>{d}</option>)}
          </select>
          <input
            type="datetime-local"
            value={startTime}
            onChange={e => setStartTime(e.target.value)}
            className="text-sm border rounded-lg px-3 py-1.5 focus:outline-none focus:ring-2 focus:ring-orange-500/20"
            style={{ background: 'var(--bg-base)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
          />
          <input
            type="datetime-local"
            value={endTime}
            onChange={e => setEndTime(e.target.value)}
            className="text-sm border rounded-lg px-3 py-1.5 focus:outline-none focus:ring-2 focus:ring-orange-500/20"
            style={{ background: 'var(--bg-base)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
          />
          <button
            type="submit"
            className="text-sm px-3 py-1.5 rounded-lg font-medium transition-colors"
            style={{ background: 'var(--accent)', color: '#fff' }}
          >
            Filter
          </button>
        </form>
      </div>

      {/* Table */}
      <div className="rounded-xl border overflow-hidden"
        style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}>
        {loading ? (
          <div className="p-8 text-center" style={{ color: 'var(--text-tertiary)' }}>Loading...</div>
        ) : rows.length === 0 ? (
          <div className="p-8 text-center" style={{ color: 'var(--text-tertiary)' }}>No data found.</div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr style={{ background: 'var(--bg-base)' }}>
                    <th className="px-4 py-2 font-medium w-8" style={{ color: 'var(--text-tertiary)' }}></th>
                    {COLS.map(c => (
                      <th
                        key={c.key}
                        className={`px-3 py-2 font-medium ${c.sortable ? 'cursor-pointer select-none' : ''}`}
                        style={{ color: 'var(--text-tertiary)' }}
                        onClick={() => handleSort(c.key)}
                      >
                        <div className="flex items-center gap-1">
                          {c.label}
                          {c.sortable && <SortIcon colKey={c.key} />}
                        </div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {sortedRows.map(row => {
                    const thumbUrl = snapshotImageUrl(row);
                    return (
                    <Fragment key={row.id}>
                      <tr
                        className="border-t transition-colors cursor-pointer"
                        style={{ borderColor: 'var(--border-subtle)' }}
                        onClick={() => setExpandedId(expandedId === row.id ? null : row.id)}
                        onMouseEnter={e => e.currentTarget.style.background = 'var(--bg-base)'}
                        onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
                      >
                        <td className="px-4 py-2">
                          {expandedId === row.id ? (
                            <EyeOff size={14} style={{ color: 'var(--accent)' }} />
                          ) : (
                            <Eye size={14} style={{ color: 'var(--text-tertiary)' }} />
                          )}
                        </td>
                        {COLS.map(c => (
                          <td key={c.key} className="px-3 py-2 font-mono" style={{ color: 'var(--text-secondary)' }}>
                            {c.key === 'image' ? (
                              thumbUrl ? (
                                <img
                                  src={thumbUrl}
                                  alt={row.camera_id}
                                  className="w-16 h-10 object-cover rounded border hover:border-orange-400 transition"
                                  style={{ borderColor: 'var(--border-subtle)' }}
                                  loading="lazy"
                                  onClick={e => { e.stopPropagation(); setPreviewUrl(thumbUrl); }}
                                />
                              ) : (
                                <span style={{ color: 'var(--text-tertiary)' }} title="No MinIO snapshot for this row">—</span>
                              )
                            ) : c.key === 'captured_at'
                              ? formatDate(row[c.key])
                              : c.key === 'snapshot_stored'
                                ? row.snapshot_stored ? 'Yes' : 'No'
                                : row[c.key] ?? '-'}
                          </td>
                        ))}
                      </tr>
                      {expandedId === row.id && (
                        <tr>
                          <td colSpan={COLS.length + 1} className="px-4 py-3"
                            style={{ background: 'var(--bg-base)' }}>
                            <pre className="text-xs font-mono overflow-x-auto rounded-lg p-3 border"
                              style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}>
                              {JSON.stringify(row, null, 2)}
                            </pre>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Pagination */}
            <div className="px-4 py-3 border-t flex items-center justify-between"
              style={{ borderColor: 'var(--border-subtle)' }}>
              <button
                onClick={() => setOffset(Math.max(0, offset - limit))}
                disabled={offset === 0}
                className="flex items-center gap-1 text-sm px-3 py-1.5 rounded-lg transition disabled:opacity-40"
                style={{ color: 'var(--text-secondary)' }}
                onMouseEnter={e => { if (offset > 0) e.currentTarget.style.background = 'var(--bg-base)'; }}
                onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
              >
                <ChevronLeft size={16} />
                <span>Prev</span>
              </button>
              <span className="text-sm" style={{ color: 'var(--text-tertiary)' }}>
                Offset {offset} · Limit {limit}
              </span>
              <button
                onClick={() => setOffset(offset + limit)}
                disabled={rows.length < limit}
                className="flex items-center gap-1 text-sm px-3 py-1.5 rounded-lg transition disabled:opacity-40"
                style={{ color: 'var(--text-secondary)' }}
                onMouseEnter={e => { if (rows.length >= limit) e.currentTarget.style.background = 'var(--bg-base)'; }}
                onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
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
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ background: 'rgba(0,0,0,0.7)' }}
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
