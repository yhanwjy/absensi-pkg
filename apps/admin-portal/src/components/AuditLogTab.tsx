import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { RefreshCw, Search, ShieldAlert, ShieldCheck } from 'lucide-react';
import { type AuditLogItem, useFastQuery } from '@absensi/shared';
import { CustomSelect } from './CustomControls';

export function AuditLogTab() {
  const [search, setSearch] = useState('');
  const [entityFilter, setEntityFilter] = useState('ALL');
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [spinning, setSpinning] = useState(false);

  const handleRefresh = async () => {
    setSpinning(true);
    await Promise.all([refresh(), new Promise((r) => setTimeout(r, 600))]);
    setSpinning(false);
  };

  const queryUrl = useMemo(() => {
    const p = new URLSearchParams();
    p.set('limit', '200');
    if (entityFilter !== 'ALL') p.set('entity_type', entityFilter);
    if (search.trim()) p.set('search', search.trim());
    return `/api/audit-logs?${p.toString()}`;
  }, [entityFilter, search]);

  const { data: logs = [], loading, refresh } = useFastQuery<AuditLogItem[]>(
    `audit:${entityFilter}:${search.trim()}`,
    queryUrl
  );

  return (
    <div className="space-y-4">
      <div className="card-surface p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-5 w-5 text-amber-600" />
              <h2 className="text-base font-extrabold text-slate-900">Audit Log</h2>
            </div>
          </div>
          <motion.button
            whileTap={{ scale: 0.96 }}
            type="button"
            onClick={() => void handleRefresh()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${spinning || loading ? 'animate-spin text-blue-600' : ''}`} /> Refresh
          </motion.button>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari NIK, nama aktor, aksi, atau ringkasan..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-xs font-medium text-slate-800 outline-none focus:border-slate-900 focus:bg-white"
            />
          </div>
          <CustomSelect
            value={entityFilter}
            onChange={(val) => setEntityFilter(val)}
            className="w-48"
            options={[
              { value: 'ALL', label: 'Semua Modul' },
              { value: 'attendance', label: 'Absensi' },
              { value: 'employee', label: 'Karyawan' },
              { value: 'request', label: 'Cuti / Izin' },
              { value: 'shift_swap', label: 'Tukar Shift' },
              { value: 'settings', label: 'Pengaturan' },
              { value: 'auth', label: 'Autentikasi' },
              { value: 'system', label: 'Sistem & Update' },
            ]}
          />
        </div>
      </div>

      <div className="card-surface overflow-hidden">
        {loading && logs.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">Memuat audit log...</div>
        ) : logs.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            <ShieldCheck className="mx-auto mb-2 h-8 w-8 text-slate-300" />
            Belum ada catatan audit log sesuai filter.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-3">Waktu</th>
                  <th className="px-4 py-3">Aktor</th>
                  <th className="px-4 py-3">Aksi</th>
                  <th className="px-4 py-3">Ringkasan</th>
                  <th className="px-4 py-3">IP</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {logs.map((log) => {
                  const hasDiff = Boolean(log.before_json || log.after_json);
                  const isOpen = expandedId === log.id;
                  return (
                    <tr
                      key={log.id}
                      onClick={() => hasDiff && setExpandedId(isOpen ? null : log.id)}
                      className={hasDiff ? 'cursor-pointer hover:bg-slate-50/80' : 'hover:bg-slate-50/50'}
                    >
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-[11px] text-slate-500">
                        {log.created_at}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-bold text-slate-800">{log.actor_name || 'System'}</div>
                        <div className="text-[11px] text-slate-500">{log.actor_nik || '-'}</div>
                      </td>
                      <td className="px-4 py-3">
                        <span className="inline-flex rounded-full bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-bold text-slate-700">
                          {log.action}
                        </span>
                        <div className="mt-0.5 text-[10px] text-slate-400">
                          {log.entity_type} {log.entity_id ? `#${log.entity_id}` : ''}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-slate-700">
                        <div>{log.summary}</div>
                        {isOpen && hasDiff && (
                          <div className="mt-2 grid gap-2 rounded-lg border border-slate-200 bg-slate-50 p-2 font-mono text-[10px] sm:grid-cols-2">
                            {log.before_json && (
                              <div>
                                <div className="font-bold text-rose-600">SEBELUM:</div>
                                <pre className="whitespace-pre-wrap break-all text-slate-600">{log.before_json}</pre>
                              </div>
                            )}
                            {log.after_json && (
                              <div>
                                <div className="font-bold text-emerald-700">SESUDAH:</div>
                                <pre className="whitespace-pre-wrap break-all text-slate-600">{log.after_json}</pre>
                              </div>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-[11px] text-slate-400">
                        {log.ip_address || '-'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
