import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { LogOut, Plus, Building2, Power, Check, X, Settings2 } from 'lucide-react';
import api from '../api/client';
import OrgManagePanel from '../components/OrgManagePanel';

// Available clinic types (must match server/src/config/verticals.js).
const VERTICALS = [
    { value: 'medical', label: 'Clínica / IPS (médica)' },
    { value: 'veterinary', label: 'Veterinaria' },
];

const EMPTY_FORM = {
    name: '', slug: '', primary_color: '#3B82F6',
    admin_username: '', admin_password: '', vertical: 'medical'
};

// Minimal platform console for the SUPERADMIN: list, create and suspend tenants,
// manage each tenant's sedes (branches) and its GoHighLevel connection.
export default function SuperAdminDashboard() {
    const navigate = useNavigate();
    const [orgs, setOrgs] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [showForm, setShowForm] = useState(false);
    const [saving, setSaving] = useState(false);
    const [expandedId, setExpandedId] = useState(null);
    const [notice, setNotice] = useState('');
    const [form, setForm] = useState(EMPTY_FORM);

    // Surface the result of the GHL OAuth round-trip (?ghl=connected|error).
    useEffect(() => {
        const params = new URLSearchParams(window.location.search);
        const ghl = params.get('ghl');
        if (ghl === 'connected') setNotice('GoHighLevel conectado correctamente.');
        else if (ghl === 'error') setError(`No se pudo conectar GoHighLevel${params.get('reason') ? ` (${params.get('reason')})` : ''}.`);
        if (ghl) window.history.replaceState({}, '', '/superadmin');
    }, []);

    const load = async () => {
        setLoading(true);
        try {
            const { data } = await api.get('/api/organizations');
            setOrgs(data);
            setError('');
        } catch (err) {
            setError(err.response?.data?.error || 'Error cargando organizaciones');
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => { load(); }, []);

    const logout = () => {
        localStorage.removeItem('token');
        localStorage.removeItem('user');
        navigate('/login');
    };

    const createOrg = async (e) => {
        e.preventDefault();
        setSaving(true);
        setError('');
        try {
            await api.post('/api/organizations', form);
            setShowForm(false);
            setForm(EMPTY_FORM);
            await load();
        } catch (err) {
            setError(err.response?.data?.error || 'Error creando organización');
        } finally {
            setSaving(false);
        }
    };

    const toggleActive = async (id) => {
        try {
            await api.patch(`/api/organizations/${id}/toggle`);
            await load();
        } catch (err) {
            setError(err.response?.data?.error || 'Error actualizando organización');
        }
    };

    return (
        <div className="min-h-screen bg-slate-900 text-slate-100">
            <header className="flex items-center justify-between px-8 py-5 border-b border-slate-700 bg-slate-800">
                <div className="flex items-center gap-3">
                    <Building2 className="text-blue-400" />
                    <div>
                        <h1 className="text-lg font-bold">Consola de Plataforma</h1>
                        <p className="text-xs text-slate-400">Gestión de organizaciones (SUPERADMIN)</p>
                    </div>
                </div>
                <button onClick={logout} className="flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-700 hover:bg-slate-600 text-sm">
                    <LogOut size={16} /> Salir
                </button>
            </header>

            <main className="max-w-5xl mx-auto px-6 py-8">
                <div className="flex items-center justify-between mb-6">
                    <h2 className="text-xl font-semibold">Organizaciones ({orgs.length})</h2>
                    <button onClick={() => setShowForm(v => !v)} className="flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-sm font-medium">
                        <Plus size={16} /> Nueva organización
                    </button>
                </div>

                {notice && <div className="mb-4 px-4 py-3 rounded-lg bg-green-500/10 border border-green-500/30 text-green-300 text-sm">{notice}</div>}
                {error && <div className="mb-4 px-4 py-3 rounded-lg bg-red-500/10 border border-red-500/30 text-red-300 text-sm">{error}</div>}

                {showForm && (
                    <form onSubmit={createOrg} className="mb-8 p-5 rounded-xl bg-slate-800 border border-slate-700 grid grid-cols-1 md:grid-cols-2 gap-4">
                        <label className="text-sm">Nombre
                            <input required value={form.name} onChange={e => setForm({ ...form, name: e.target.value })}
                                className="mt-1 w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-600" placeholder="Clínica Ejemplo" />
                        </label>
                        <label className="text-sm">Slug (subdominio)
                            <input required value={form.slug} onChange={e => setForm({ ...form, slug: e.target.value })}
                                className="mt-1 w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-600" placeholder="clinica-ejemplo" />
                        </label>
                        <label className="text-sm">Tipo de clínica
                            <select value={form.vertical} onChange={e => setForm({ ...form, vertical: e.target.value })}
                                className="mt-1 w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-600">
                                {VERTICALS.map(v => <option key={v.value} value={v.value}>{v.label}</option>)}
                            </select>
                        </label>
                        <label className="text-sm">Usuario admin
                            <input required value={form.admin_username} onChange={e => setForm({ ...form, admin_username: e.target.value })}
                                className="mt-1 w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-600" placeholder="admin" />
                        </label>
                        <label className="text-sm">Contraseña admin
                            <input required type="password" value={form.admin_password} onChange={e => setForm({ ...form, admin_password: e.target.value })}
                                className="mt-1 w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-600" placeholder="••••••" />
                        </label>
                        <label className="text-sm">Color de marca
                            <input type="color" value={form.primary_color} onChange={e => setForm({ ...form, primary_color: e.target.value })}
                                className="mt-1 w-full h-10 rounded-lg bg-slate-900 border border-slate-600" />
                        </label>
                        <div className="flex items-end">
                            <button disabled={saving} className="px-5 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-sm font-medium disabled:opacity-50">
                                {saving ? 'Creando...' : 'Crear'}
                            </button>
                        </div>
                    </form>
                )}

                {loading ? (
                    <p className="text-slate-400">Cargando...</p>
                ) : (
                    <div className="space-y-3">
                        {orgs.map(o => (
                            <div key={o.id} className="rounded-xl bg-slate-800 border border-slate-700">
                                <div className="flex items-center justify-between p-4">
                                    <div className="flex items-center gap-4">
                                        <span className="w-4 h-4 rounded-full" style={{ background: o.primary_color || '#3B82F6' }} />
                                        <div>
                                            <p className="font-semibold flex items-center gap-2">
                                                {o.name}
                                                <span className="text-[10px] uppercase tracking-wide px-2 py-0.5 rounded-full bg-slate-700 text-slate-300">
                                                    {o.vertical === 'veterinary' ? 'Veterinaria' : 'Médica'}
                                                </span>
                                            </p>
                                            <p className="text-xs text-slate-400">{o.slug} · {o.user_count} usuario(s) · plan {o.plan}</p>
                                        </div>
                                    </div>
                                    <div className="flex items-center gap-3">
                                        <span className={`flex items-center gap-1 text-xs px-2 py-1 rounded-full ${o.is_active ? 'bg-green-500/15 text-green-400' : 'bg-red-500/15 text-red-400'}`}>
                                            {o.is_active ? <Check size={12} /> : <X size={12} />}{o.is_active ? 'Activa' : 'Suspendida'}
                                        </span>
                                        <button onClick={() => setExpandedId(expandedId === o.id ? null : o.id)} title="Gestionar sedes e integraciones"
                                            className={`p-2 rounded-lg ${expandedId === o.id ? 'bg-blue-600 hover:bg-blue-500' : 'bg-slate-700 hover:bg-slate-600'}`}>
                                            <Settings2 size={16} />
                                        </button>
                                        <button onClick={() => toggleActive(o.id)} title="Activar/Suspender"
                                            className="p-2 rounded-lg bg-slate-700 hover:bg-slate-600">
                                            <Power size={16} />
                                        </button>
                                    </div>
                                </div>
                                {expandedId === o.id && <div className="px-4 pb-4"><OrgManagePanel org={o} /></div>}
                            </div>
                        ))}
                    </div>
                )}
            </main>
        </div>
    );
}
