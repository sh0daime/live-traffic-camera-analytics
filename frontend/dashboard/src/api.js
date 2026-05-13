import axios from 'axios';

const api = axios.create({
  baseURL: '/api',
  timeout: 15000,
});

api.interceptors.response.use(
  (res) => res,
  (err) => {
    console.error('[API Error]', err.config?.url, err.message);
    return Promise.reject(err);
  }
);

export const fetchSummary = (hours = 24) =>
  api.get('/summary', { params: { hours } }).then(r => r.data);

export const fetchCameras = (params) =>
  api.get('/cameras', { params }).then(r => r.data);

export const fetchRegions = () =>
  api.get('/regions').then(r => r.data);

export const fetchDistricts = (region) =>
  api.get('/districts', { params: region ? { region } : {} }).then(r => r.data);

export const fetchTrends = (region, hours = 24, granularity = '1h') =>
  api.get('/trends', { params: { region, hours, granularity } }).then(r => r.data);

export const fetchCameraDetail = (cameraId, hours = 24) =>
  api.get(`/camera/${cameraId}`, { params: { hours } }).then(r => r.data);

export const fetchCameraMetadata = (cameraId) =>
  api.get(`/cameras/${cameraId}/metadata`).then(r => r.data);

export const fetchCameraMinuteCounts = (cameraId, hours = 24) =>
  api.get(`/cameras/${cameraId}/minute-counts`, { params: { hours } }).then(r => r.data);

export const fetchCameraHourlySummary = (cameraId, hours = 168) =>
  api.get(`/cameras/${cameraId}/hourly-summary`, { params: { hours } }).then(r => r.data);

export const fetchCameraPredictionsVsActual = (cameraId, limit = 100) =>
  api.get(`/cameras/${cameraId}/predictions-vs-actual`, { params: { limit } }).then(r => r.data);

export const fetchRawData = (params) =>
  api.get('/raw-data', { params }).then(r => r.data);

export const exportRawDataCsv = (params) =>
  api.get('/raw-data/export', { params, responseType: 'blob' }).then(r => r.data);

export const fetchPredictions = (cameraId, limit = 50) =>
  api.get('/predictions', { params: { camera_id: cameraId, limit } }).then(r => r.data);

export const fetchModelMetrics = () =>
  api.get('/model-metrics').then(r => r.data);

export const fetchBusiestCameras = (limit = 10) =>
  api.get('/busiest-cameras', { params: { limit } }).then(r => r.data);

export const fetchLatencyTrend = (hours = 24, granularity = '1h') =>
  api.get('/latency-trend', { params: { hours, granularity } }).then(r => r.data);

export const fetchBacktests = (params) =>
  api.get('/backtests', { params }).then(r => r.data);

export const fetchSnapshots = (cameraId, limit = 50) =>
  api.get('/snapshots', { params: { camera_id: cameraId, limit } }).then(r => r.data);

export const fetchSystemHealth = () =>
  api.get('/system/health').then(r => r.data);

export const triggerPrediction = () =>
  api.post('/run-prediction').then(r => r.data);

export const fetchPredictionStatus = () =>
  api.get('/run-prediction/status').then(r => r.data);

export default api;
