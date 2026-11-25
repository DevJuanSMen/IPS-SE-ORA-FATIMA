import axios from 'axios';
import { getOrgSlug } from './tenant';

// Centralized API layer for the SaaS frontend.
//
// - `baseURL` comes from VITE_API_URL (empty by default so relative "/api/..."
//   calls keep working behind the nginx proxy).
// - Every request carries the auth token and the tenant header `X-Org-Slug` so
//   the backend can scope data to the current organization.
// - A 401 clears the session and redirects to login.
//
// We attach these interceptors both to a dedicated `api` instance (preferred for
// new code: `import api from '.../api/client'`) and to the GLOBAL axios, so the
// existing code that still calls `axios.get('/api/...')` is tenant-aware too. The
// per-page axios usages can be migrated to `api` incrementally.

const baseURL = import.meta.env.VITE_API_URL || '';

function attachInterceptors(instance) {
  instance.interceptors.request.use(
    (config) => {
      const token = localStorage.getItem('token');
      if (token) config.headers['Authorization'] = `Bearer ${token}`;

      const slug = getOrgSlug();
      if (slug) config.headers['X-Org-Slug'] = slug;

      return config;
    },
    (error) => Promise.reject(error)
  );

  instance.interceptors.response.use(
    (response) => response,
    (error) => {
      if (error.response && error.response.status === 401) {
        localStorage.removeItem('token');
        localStorage.removeItem('user');
        if (window.location.pathname !== '/login') {
          window.location.href = '/login';
        }
      }
      return Promise.reject(error);
    }
  );
}

const api = axios.create({ baseURL });
attachInterceptors(api);

// Make legacy global-axios calls tenant-aware without a mass rewrite.
axios.defaults.baseURL = baseURL;
attachInterceptors(axios);

export default api;
export { attachInterceptors, baseURL };
