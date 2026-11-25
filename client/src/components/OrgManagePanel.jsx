import React, { useState, useEffect, useCallback } from 'react';
import { Plug, Check, X, Trash2, Plus, MapPin, RefreshCw } from 'lucide-react';
import api from '../api/client';

// Per-organization management used by the SUPERADMIN console: GHL connection status
// (connect / disconnect) and the clinic's sedes (branches). All calls carry
// ?organizationId so the backend scopes them to the selected tenant.
export default function OrgManagePanel({ org }) {
    const qs = `?organizationId=${org.id}`;

    const [ghl, setGhl] = useState(null);
    const [ghlBusy, setGhlBusy] = useState(false);
    const [branches, setBranches] = useState([]);
    const [error, setError] = useState('');
    const [form, setForm] = useState({ name: '', city: '', address: '', phone: '', ghl_calendar_id: '' });
    const [savingBranch, setSavingBranch] = useState(false);

    const loadGhl = useCallback(async () => {
        try {
            const { data } = await api.get(`/api/integrations/ghl/status${qs}`);
            setGhl(data);
        } catch (err) {
            setGhl(null);
            setError(err.response?.data?.error || 'Error cargando estado de GHL');
        }
    }, [qs]);

    const loadBranches = useCallback(async () => {
        try {
            const { data } = await api.get(`/api/branches${qs}`);
            setBranches(data);
        } catch (err) {
            setError(err.response?.data?.error || 'Error cargando sedes');
        }
    }, [qs]);

    useEffect(() => { loadGhl(); loadBranches(); }, [loadGhl, loadBranches]);

    const connectGhl = async () => {
        setGhlBusy(true);
        setError('');
        try {
            const { data } = await api.get(`/api/integrations/ghl/connect${qs}`);
            // Full-page redirect to GHL's consent screen; it returns to /superadmin?ghl=...
            window.location.href = data.url;
        } catch (err) {
            setError(err.response?.data?.error || 'No se pudo iniciar la conexión con GHL');
            setGhlBusy(false);
        }
    };

    const disconnectGhl = async () => {
        if (!window.confirm('¿Desconectar GoHighLevel de esta organización?')) return;
        setGhlBusy(true);
        try {
            await api.delete(`/api/integrations/ghl${qs}`);
            await loadGhl();
        } catch (err) {
            setError(err.response?.data?.error || 'Error desconectando GHL');
        } finally {
            setGhlBusy(false);
        }
    };

    const addBranch = async (e) => {
        e.preventDefault();
        if (!form.name.trim()) return;
        setSavingBranch(true);
        setError('');
        try {
            await api.post(`/api/branches${qs}`, { ...form, organization_id: org.id });
            setForm({ name: '', city: '', address: '', phone: '', ghl_calendar_id: '' });
            await loadBranches();
        } catch (err) {
            setError(err.response?.data?.error || 'Error creando sede');
        } finally {
            setSavingBranch(false);
        }
    };

    const deleteBranch = async (id) => {
        if (!window.confirm('¿Eliminar esta sede?')) return;
        try {
            await api.delete(`/api/branches/${id}${qs}`);
            await loadBranches();
        } catch (err) {
            setError(err.response?.data?.error || 'Error eliminando sede');
        }
    };

    return (
        <div className="mt-3 p-5 rounded-xl bg-slate-900/60 border border-slate-700 space-y-6">
            {error && <div className="px-3 py-2 rounded-lg bg-red-500/10 border border-red-500/30 text-red-300 text-xs">{error}</div>}

            {/* GoHighLevel connection */}
            <section>
                <div className="flex items-center justify-between mb-3">
                    <h4 className="flex items-center gap-2 text-sm font-semibold text-slate-200">
                        <Plug size={16} className="text-blue-400" /> GoHighLevel
                    </h4>
                    <button onClick={loadGhl} className="p-1.5 rounded-lg hover:bg-slate-700 text-slate-400" title="Refrescar">
                        <RefreshCw size={14} />
                    </button>
                </div>

                {!ghl ? (
                    <p className="text-xs text-slate-500">Cargando…</p>
                ) : !ghl.configured ? (
                    <p className="text-xs text-amber-400">
                        La integración GHL no está configurada en el servidor (faltan credenciales del Marketplace).
                    </p>
                ) : ghl.connected ? (
                    <div className="flex items-center justify-between">
                        <div className="text-xs text-slate-300">
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-green-500/15 text-green-400 mr-2">
                                <Check size={12} /> Conectada
                            </span>
                            Location: <code className="text-slate-400">{ghl.location_id || '—'}</code>
                        </div>
                        <button onClick={disconnectGhl} disabled={ghlBusy}
                            className="text-xs px-3 py-1.5 rounded-lg bg-slate-700 hover:bg-slate-600 disabled:opacity-50">
                            Desconectar
                        </button>
                    </div>
                ) : (
                    <div className="flex items-center justify-between">
                        <span className="inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-full bg-slate-700 text-slate-300">
                            <X size={12} /> No conectada {ghl.last_error ? '(error previo)' : ''}
                        </span>
                        <button onClick={connectGhl} disabled={ghlBusy}
                            className="text-xs px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50">
                            {ghlBusy ? 'Redirigiendo…' : 'Conectar GHL'}
                        </button>
                    </div>
                )}
            </section>

            {/* Sedes / branches */}
            <section>
                <h4 className="flex items-center gap-2 text-sm font-semibold text-slate-200 mb-3">
                    <MapPin size={16} className="text-blue-400" /> Sedes ({branches.length})
                </h4>

                <div className="space-y-2 mb-4">
                    {branches.length === 0 && <p className="text-xs text-slate-500">Sin sedes aún.</p>}
                    {branches.map(b => (
                        <div key={b.id} className="flex items-center justify-between px-3 py-2 rounded-lg bg-slate-800 border border-slate-700">
                            <div className="text-xs">
                                <p className="font-medium text-slate-200">{b.name}{b.city ? ` · ${b.city}` : ''}</p>
                                <p className="text-slate-500">
                                    {b.phone || 'sin teléfono'} · calendario GHL: <code>{b.ghl_calendar_id || '—'}</code>
                                </p>
                            </div>
                            <button onClick={() => deleteBranch(b.id)} className="p-1.5 rounded-lg hover:bg-red-500/10 text-red-400" title="Eliminar">
                                <Trash2 size={14} />
                            </button>
                        </div>
                    ))}
                </div>

                <form onSubmit={addBranch} className="grid grid-cols-1 md:grid-cols-5 gap-2">
                    <input required value={form.name} onChange={e => setForm({ ...form, name: e.target.value })}
                        placeholder="Nombre sede" className="px-2 py-1.5 rounded-lg bg-slate-900 border border-slate-600 text-xs" />
                    <input value={form.city} onChange={e => setForm({ ...form, city: e.target.value })}
                        placeholder="Ciudad" className="px-2 py-1.5 rounded-lg bg-slate-900 border border-slate-600 text-xs" />
                    <input value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })}
                        placeholder="Teléfono" className="px-2 py-1.5 rounded-lg bg-slate-900 border border-slate-600 text-xs" />
                    <input value={form.ghl_calendar_id} onChange={e => setForm({ ...form, ghl_calendar_id: e.target.value })}
                        placeholder="ID calendario GHL" className="px-2 py-1.5 rounded-lg bg-slate-900 border border-slate-600 text-xs" />
                    <button disabled={savingBranch}
                        className="flex items-center justify-center gap-1 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-medium disabled:opacity-50">
                        <Plus size={14} /> {savingBranch ? '…' : 'Agregar'}
                    </button>
                </form>
            </section>
        </div>
    );
}
