import React from 'react';
import { HeartPulse } from 'lucide-react';
import { useOrg } from '../context/OrgContext';

// Renders the current tenant's uploaded logo, or a neutral branded placeholder
// (a medical icon tinted with the org's primary color) when the tenant has none.
// It intentionally never falls back to any specific clinic's logo.
export default function OrgLogo({ className = '', size = 28 }) {
    const { org } = useOrg();

    if (org.logo_url) {
        return <img src={org.logo_url} alt={`${org.name} Logo`} className={`${className} object-contain`} />;
    }

    const color = org.primary_color || '#3B82F6';
    return (
        <span
            className={`inline-flex items-center justify-center rounded-2xl aspect-square ${className}`}
            style={{ backgroundColor: `${color}1A`, color }}
            role="img"
            aria-label={`${org.name} Logo`}
        >
            <HeartPulse size={size} />
        </span>
    );
}
