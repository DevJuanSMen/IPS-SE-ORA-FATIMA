import React, { createContext, useContext, useEffect, useState } from 'react';
import api from '../api/client';
import { getOrgSlug } from '../api/tenant';

// Provides the current organization's branding (name, logo, colors, contact) to
// the whole app, replacing the previously hard-coded clinic identity. Branding is
// fetched from the public /api/organizations/branding endpoint, which resolves the
// tenant from the X-Org-Slug header (see api/client.js).

const FALLBACK_BRANDING = {
  name: 'Portal de Citas',
  slug: null,
  logo_url: null,
  primary_color: '#3B82F6',
  contact_email: null,
  contact_phone: null,
  contact_url: null,
};

const OrgContext = createContext({ org: FALLBACK_BRANDING, loading: true, error: null });

export function OrgProvider({ children }) {
  const [org, setOrg] = useState(FALLBACK_BRANDING);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // Fetch (or re-fetch) the current tenant's branding. Exposed as refresh() so views
  // that edit branding (e.g. BrandingSettings) can update the whole app in place.
  const loadBranding = React.useCallback(async () => {
    if (!getOrgSlug()) {
      setLoading(false);
      return;
    }
    try {
      const { data } = await api.get('/api/organizations/branding');
      setOrg({ ...FALLBACK_BRANDING, ...data });
      setError(null);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadBranding(); }, [loadBranding]);

  // Apply branding to the document (title + brand color CSS variable).
  useEffect(() => {
    if (org?.name) document.title = org.name;
    if (org?.primary_color) {
      document.documentElement.style.setProperty('--brand-color', org.primary_color);
    }
  }, [org]);

  return (
    <OrgContext.Provider value={{ org, loading, error, refresh: loadBranding }}>
      {children}
    </OrgContext.Provider>
  );
}

export function useOrg() {
  return useContext(OrgContext);
}

export default OrgContext;
