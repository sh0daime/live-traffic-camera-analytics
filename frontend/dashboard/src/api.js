import axios from 'axios';

const api = axios.create({
  baseURL: '/api',
  timeout: 10000,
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

export const fetchCameras = () =>
  api.get('/cameras').then(r => r.data);

export const fetchTrends = (region, hours = 24) =>
  api.get('/trends', { params: { region, hours } }).then(r => r.data);

export const fetchCameraDetail = (cameraId) =>
  api.get(`/camera/${cameraId}`).then(r => r.data);

export const fetchRawData = (cameraId, limit = 50, offset = 0) =>
  api.get('/raw-data', { params: { camera_id: cameraId, limit, offset } }).then(r => r.data);

export const fetchPredictions = (cameraId, limit = 50) =>
  api.get('/predictions', { params: { camera_id: cameraId, limit } }).then(r => r.data);

export const fetchModelMetrics = () =>
  api.get('/model-metrics').then(r => r.data);

export default api;
