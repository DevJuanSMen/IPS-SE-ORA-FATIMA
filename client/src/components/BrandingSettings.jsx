import React, { useState, useRef } from 'react';
import { Building2, Upload, Check, Loader2, Image as ImageIcon } from 'lucide-react';
import api from '../api/client';
import { useOrg } from '../context/OrgContext';

// Self-service branding editor for a clinic ADMIN: name, logo, brand color and
// contact info. Saving updates the organization and refreshes the app-wide branding
// in place (no reload). Backed by PUT /api/organizations/ (scoped to the caller's org).
export default function BrandingSettings() {
    const { org, refresh } = useOrg();
    const fileRef = useRef(null);

    const [form, setForm] = useState({
        name: org.name || '',
        primary_color: org.primary_color || '#3B82F6',
        logo_url: org.logo_url || '',
        contact_email: org.contact_email || '',
        contact_phone: org.contact_phone || '',
        contact_url: org.contact_url || '',
    });
    const [saving, setSaving] = useState(false);
    const [message, setMessage] = useState(null); // { type: 'ok'|'err', text }

    const set = (k, v) => setForm(f => ({ ...f, [k]: v }));

    const onPickLogo = (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        if (!file.type.startsWith('image/')) {
            setMessage({ type: 'err', text: 'El archivo debe ser una imagen.' });
            return;
        }
        if (file.size > 1024 * 1024) {
            setMessage({ type: 'err', text: 'La imagen no debe superar 1 MB.' });
            return;
        }
        const reader = new FileReader();
        reader.onload = () => set('logo_url', reader.result);
        reader.readAsDataURL(file);
    };

    const save = async (e) => {
        e.preventDefault();
        setSaving(true);
        setMessage(null);
        try {
            await api.put('/api/organizations', form);
            await refresh();
            setMessage({ type: 'ok', text: 'Marca actualizada correctamente.' });
        } catch (err) {
            setMessage({ type: 'err', text: err.response?.data?.error || 'Error al guardar' });
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="max-w-3xl">
            <div className="flex items-center gap-3 mb-6">
                <Building2 className="text-blue-500" />
                <div>
                    <h2 className="text-xl font-bold text-slate-800 dark:text-white">Personalización de marca</h2>
                    <p className="text-sm text-slate-500 dark:text-slate-400">Configura la identidad de tu clínica en la plataforma.</p>
                </div>
            </div>

            {message && (
                <div className={`mb-5 px-4 py-3 rounded-xl text-sm border ${message.type === 'ok'
                    ? 'bg-green-500/10 border-green-500/30 text-green-600 dark:text-green-400'
                    : 'bg-red-500/10 border-red-500/30 text-red-600 dark:text-red-400'}`}>
                    {message.text}
                </div>
            )}

            <form onSubmit={save} className="space-y-6 bg-white dark:bg-[#1F232B] p-6 rounded-2xl border border-slate-200 dark:border-[#2C313C]">
                {/* Logo */}
                <div className="flex items-center gap-5">
                    <div className="h-24 w-24 rounded-2xl border border-slate-200 dark:border-slate-700 flex items-center justify-center overflow-hidden bg-slate-50 dark:bg-slate-800 shrink-0">
                        {form.logo_url
                            ? <img src={form.logo_url} alt="Logo" className="h-full w-full object-contain" />
                            : <ImageIcon className="text-slate-300 dark:text-slate-600" size={36} />}
                    </div>
                    <div>
                        <label className="text-sm font-medium text-slate-700 dark:text-slate-200">Logo</label>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mb-2">PNG o JPG, máximo 1 MB.</p>
                        <div className="flex gap-2">
                            <button type="button" onClick={() => fileRef.current?.click()}
                                className="flex items-center gap-2 px-3 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-sm">
                                <Upload size={15} /> Subir logo
                            </button>
                            {form.logo_url && (
                                <button type="button" onClick={() => set('logo_url', '')}
                                    className="px-3 py-2 rounded-lg bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 text-sm">
                                    Quitar
                                </button>
                            )}
                        </div>
                        <input ref={fileRef} type="file" accept="image/*" onChange={onPickLogo} className="hidden" />
                    </div>
                </div>

                {/* Name + color */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <label className="text-sm text-slate-700 dark:text-slate-200">Nombre de la clínica
                        <input value={form.name} onChange={e => set('name', e.target.value)}
                            className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-800 dark:text-white" />
                    </label>
                    <label className="text-sm text-slate-700 dark:text-slate-200">Color de marca
                        <div className="mt-1 flex items-center gap-3">
                            <input type="color" value={form.primary_color} onChange={e => set('primary_color', e.target.value)}
                                className="h-10 w-14 rounded-lg border border-slate-300 dark:border-slate-600 bg-transparent" />
                            <span className="text-sm text-slate-500">{form.primary_color}</span>
                        </div>
                    </label>
                </div>

                {/* Contact */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <label className="text-sm text-slate-700 dark:text-slate-200">Email de contacto
                        <input type="email" value={form.contact_email} onChange={e => set('contact_email', e.target.value)}
                            className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-800 dark:text-white" />
                    </label>
                    <label className="text-sm text-slate-700 dark:text-slate-200">Teléfono
                        <input value={form.contact_phone} onChange={e => set('contact_phone', e.target.value)}
                            className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-800 dark:text-white" />
                    </label>
                    <label className="text-sm text-slate-700 dark:text-slate-200">Sitio / URL de contacto
                        <input value={form.contact_url} onChange={e => set('contact_url', e.target.value)}
                            className="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-800 dark:text-white" />
                    </label>
                </div>

                <div className="flex justify-end">
                    <button disabled={saving}
                        className="flex items-center gap-2 px-5 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium disabled:opacity-50">
                        {saving ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} />}
                        {saving ? 'Guardando...' : 'Guardar cambios'}
                    </button>
                </div>
            </form>
        </div>
    );
}
