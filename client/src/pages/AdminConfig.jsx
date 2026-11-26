import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, MapPin, Clock, Info, Plus, Trash2, Save, Bot, Plug, Check } from 'lucide-react';
import api from '../api/client';

// Admin configuration hub: register sedes, set the bot's attention hours, and edit
// the general info the bot serves during the day. Rendered either standalone (route
// /configuracion) or embedded as a tab inside the admin layout (embedded=true).
export default function AdminConfig({ embedded = false }) {
    const navigate = useNavigate();
    const [branches, setBranches] = useState([]);
    const [hours, setHours] = useState(null);
    const [info, setInfo] = useState(null);
    const [ghl, setGhl] = useState(null);
    const [newBranch, setNewBranch] = useState({ name: '', city: '', address: '', phone: '', ghl_user_id: '' });
    const [msg, setMsg] = useState('');
    const [err, setErr] = useState('');

    const load = useCallback(async () => {
        try {
            const [b, c] = await Promise.all([api.get('/api/branches'), api.get('/api/config')]);
            setBranches(b.data);
            setHours(c.data.hours);
            setInfo(c.data.info);
        } catch (e) {
            setErr(e.response?.data?.error || 'Error cargando configuración');
        }
        // GHL status is best-effort: if it fails, the card just shows "no conectada".
        try { const g = await api.get('/api/integrations/ghl/status'); setGhl(g.data); } catch { setGhl(null); }
    }, []);

    const connectGhl = async () => {
        try {
            const { data } = await api.get('/api/integrations/ghl/connect');
            window.location.href = data.url; // GHL consent, returns to the app
        } catch (e2) {
            fail(e2, 'La integración de GoHighLevel aún no está configurada en el servidor.');
        }
    };
    useEffect(() => { load(); }, [load]);

    const flash = (m) => { setMsg(m); setErr(''); setTimeout(() => setMsg(''), 2500); };
    const fail = (e, fb) => setErr(e.response?.data?.error || fb);

    const addBranch = async (e) => {
        e.preventDefault();
        if (!newBranch.name.trim()) return;
        try {
            await api.post('/api/branches', newBranch);
            setNewBranch({ name: '', city: '', address: '', phone: '', ghl_user_id: '' });
            await load();
            flash('Sede agregada');
        } catch (e2) { fail(e2, 'Error creando sede'); }
    };
    const delBranch = async (id) => {
        if (!window.confirm('¿Eliminar esta sede?')) return;
        try { await api.delete(`/api/branches/${id}`); await load(); flash('Sede eliminada'); }
        catch (e2) { fail(e2, 'Error eliminando sede'); }
    };

    const saveHours = async () => {
        try { const { data } = await api.put('/api/config', { hours }); setHours(data.hours); flash('Horario guardado'); }
        catch (e2) { fail(e2, 'Error guardando horario'); }
    };
    const saveInfo = async () => {
        try { const { data } = await api.put('/api/config', { info }); setInfo(data.info); flash('Información guardada'); }
        catch (e2) { fail(e2, 'Error guardando información'); }
    };

    const field = 'mt-1 w-full px-3 py-2 rounded-lg bg-white border border-slate-300 text-sm';
    const card = 'bg-white rounded-2xl border border-slate-200 shadow-sm p-6';

    const content = (
        <>
            {msg && <div className="px-4 py-2 rounded-lg bg-green-50 border border-green-200 text-green-700 text-sm">{msg}</div>}
            {err && <div className="px-4 py-2 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm">{err}</div>}

            {/* Mensajería / GoHighLevel */}
            <section className={card}>
                <h2 className="flex items-center gap-2 font-semibold mb-2"><Plug size={18} className="text-blue-600" /> Mensajería · GoHighLevel</h2>
                <p className="text-sm text-slate-500 mb-4">WhatsApp, Instagram y Facebook (oficiales) se conectan aquí a través de GoHighLevel. Cada sede se rutea al asesor con su <span className="font-medium">ID asesor GHL</span>.</p>
                {ghl?.connected ? (
                    <div className="flex items-center gap-2 text-sm text-green-600 font-medium">
                        <Check size={16} /> Conectada{ghl.location_id ? ` · Location ${ghl.location_id}` : ''}
                    </div>
                ) : (
                    <div className="flex flex-wrap items-center gap-3">
                        <button onClick={connectGhl} className="flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium">
                            <Plug size={16} /> Conectar GoHighLevel
                        </button>
                        {ghl && !ghl.configured && (
                            <span className="text-xs text-amber-600">Faltan las credenciales de GHL en el servidor (se configuran al tener la cuenta).</span>
                        )}
                    </div>
                )}
            </section>

            {/* Sedes */}
            <section className={card}>
                <h2 className="flex items-center gap-2 font-semibold mb-4"><MapPin size={18} className="text-blue-600" /> Sedes</h2>
                <div className="space-y-2 mb-4">
                    {branches.length === 0 && <p className="text-sm text-slate-400">Aún no hay sedes registradas.</p>}
                    {branches.map(b => (
                        <div key={b.id} className="flex items-center justify-between px-3 py-2 rounded-lg bg-slate-50 border border-slate-200">
                            <div className="text-sm">
                                <p className="font-medium">{b.name}{b.city ? ` · ${b.city}` : ''}</p>
                                <p className="text-slate-500 text-xs">{b.phone || 'sin teléfono'}{b.ghl_user_id ? ` · asesor GHL: ${b.ghl_user_id}` : ''}</p>
                            </div>
                            <button onClick={() => delBranch(b.id)} className="p-2 rounded-lg hover:bg-red-50 text-red-500"><Trash2 size={16} /></button>
                        </div>
                    ))}
                </div>
                <form onSubmit={addBranch} className="grid grid-cols-1 md:grid-cols-5 gap-2">
                    <input value={newBranch.name} onChange={e => setNewBranch({ ...newBranch, name: e.target.value })} placeholder="Nombre sede *" className="px-2 py-2 rounded-lg bg-white border border-slate-300 text-sm" />
                    <input value={newBranch.city} onChange={e => setNewBranch({ ...newBranch, city: e.target.value })} placeholder="Ciudad" className="px-2 py-2 rounded-lg bg-white border border-slate-300 text-sm" />
                    <input value={newBranch.phone} onChange={e => setNewBranch({ ...newBranch, phone: e.target.value })} placeholder="Teléfono" className="px-2 py-2 rounded-lg bg-white border border-slate-300 text-sm" />
                    <input value={newBranch.ghl_user_id} onChange={e => setNewBranch({ ...newBranch, ghl_user_id: e.target.value })} placeholder="ID asesor GHL" className="px-2 py-2 rounded-lg bg-white border border-slate-300 text-sm" />
                    <button className="flex items-center justify-center gap-1 px-3 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium"><Plus size={16} /> Agregar</button>
                </form>
            </section>

            {/* Horario del bot */}
            {hours && (
                <section className={card}>
                    <h2 className="flex items-center gap-2 font-semibold mb-4"><Clock size={18} className="text-blue-600" /> Horario de atención del bot</h2>
                    <p className="text-sm text-slate-500 mb-4">El bot atiende completo (agenda citas) dentro de esta franja. Fuera de ella entrega información general y pasa la conversación a un asesor.</p>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                        <label className="text-sm">Bot activo
                            <select value={hours.enabled ? '1' : '0'} onChange={e => setHours({ ...hours, enabled: e.target.value === '1' })} className={field}>
                                <option value="1">Sí</option><option value="0">No</option>
                            </select>
                        </label>
                        <label className="text-sm">Atiende desde
                            <input type="time" value={hours.fullStart} onChange={e => setHours({ ...hours, fullStart: e.target.value })} className={field} />
                        </label>
                        <label className="text-sm">Atiende hasta
                            <input type="time" value={hours.fullEnd} onChange={e => setHours({ ...hours, fullEnd: e.target.value })} className={field} />
                        </label>
                        <label className="text-sm md:col-span-2">Zona horaria
                            <input value={hours.timezone} onChange={e => setHours({ ...hours, timezone: e.target.value })} className={field} placeholder="America/Bogota" />
                        </label>
                        <label className="text-sm flex items-end gap-2">
                            <input type="checkbox" checked={!!hours.everyday} onChange={e => setHours({ ...hours, everyday: e.target.checked })} /> Todos los días
                        </label>
                    </div>
                    <button onClick={saveHours} className="mt-4 flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium"><Save size={16} /> Guardar horario</button>
                </section>
            )}

            {/* Información del bot */}
            {info && (
                <section className={card}>
                    <h2 className="flex items-center gap-2 font-semibold mb-4"><Info size={18} className="text-blue-600" /> Información que entrega el bot</h2>
                    <p className="text-sm text-slate-500 mb-4">Lo que el bot responde en horario de información (antes de pasar al asesor).</p>
                    <div className="space-y-3">
                        {[
                            ['general', 'Mensaje general / bienvenida'],
                            ['services', 'Servicios'],
                            ['prices', 'Precios'],
                            ['hours', 'Horarios de atención'],
                            ['addresses', 'Direcciones'],
                            ['handoffMessage', 'Mensaje al pasar al asesor'],
                        ].map(([key, label]) => (
                            <label key={key} className="block text-sm">{label}
                                <textarea value={info[key] || ''} onChange={e => setInfo({ ...info, [key]: e.target.value })} rows={key === 'general' || key === 'services' ? 3 : 2} className={field} />
                            </label>
                        ))}
                    </div>
                    <button onClick={saveInfo} className="mt-4 flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium"><Save size={16} /> Guardar información</button>
                </section>
            )}
        </>
    );

    // Embedded as a tab: render just the content full-width (matches other modules).
    if (embedded) return <div className="space-y-6">{content}</div>;

    // Standalone page (route /configuracion).
    return (
        <div className="min-h-screen bg-slate-50 text-slate-800">
            <header className="flex items-center gap-3 px-6 py-4 border-b bg-white">
                <button onClick={() => navigate('/')} className="p-2 rounded-lg hover:bg-slate-100"><ArrowLeft size={18} /></button>
                <Bot className="text-blue-600" />
                <h1 className="text-lg font-bold">Configuración</h1>
            </header>
            <main className="max-w-4xl mx-auto px-4 py-8 space-y-6">{content}</main>
        </div>
    );
}
