import { useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowLeftRight, Check, RefreshCw, X } from 'lucide-react';
import { type ShiftSwapRequest, useFastQuery } from '@absensi/shared';

const STATUS_LABEL: Record<ShiftSwapRequest['status'], { label: string; cls: string }> = {
  pending_target: { label: 'Menunggu Rekan', cls: 'bg-slate-100 text-slate-700' },
  pending_supervisor: { label: 'Menunggu Atasan', cls: 'bg-amber-100 text-amber-800' },
  pending_hr: { label: 'Menunggu HR', cls: 'bg-blue-100 text-blue-800' },
  approved: { label: 'Disetujui', cls: 'bg-emerald-100 text-emerald-800' },
  rejected: { label: 'Ditolak', cls: 'bg-rose-100 text-rose-700' },
};

export function ShiftSwapsTab({ onToast }: { onToast: (msg: string, ok?: boolean) => void }) {
  const { data: swaps = [], loading, refresh } = useFastQuery<ShiftSwapRequest[]>(
    'shift-swaps:all',
    '/api/shift-swaps'
  );
  const [busyId, setBusyId] = useState<number | null>(null);
  const [spinning, setSpinning] = useState(false);

  const handleRefresh = async () => {
    setSpinning(true);
    await Promise.all([refresh(), new Promise((r) => setTimeout(r, 600))]);
    setSpinning(false);
  };

  const handleAction = async (id: number, action: 'approve' | 'reject') => {
    setBusyId(id);
    try {
      const res = await fetch(`/api/shift-swaps/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      const data = await res.json();
      if (!res.ok) {
        onToast(data.error || 'Gagal memproses tukar shift', false);
      } else {
        onToast(data.message || (action === 'approve' ? 'Tukar shift disetujui & jadwal diterapkan!' : 'Tukar shift ditolak.'), true);
        await refresh();
      }
    } catch {
      onToast('Gagal terhubung ke server', false);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="card-surface p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <ArrowLeftRight className="h-5 w-5 text-indigo-600" />
              <h2 className="text-base font-extrabold text-slate-900">Tukar Shift</h2>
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
      </div>

      <div className="card-surface overflow-hidden">
        {loading && swaps.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">Memuat pengajuan tukar shift...</div>
        ) : swaps.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">Belum ada pengajuan tukar shift.</div>
        ) : (
          <div className="divide-y divide-slate-100">
            {swaps.map((sw) => {
              const badge = STATUS_LABEL[sw.status] || STATUS_LABEL.pending_target;
              const canProcess = sw.status === 'pending_supervisor' || sw.status === 'pending_hr';
              return (
                <div key={sw.id} className="flex flex-wrap items-center justify-between gap-4 p-4">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-lg bg-slate-900 px-2 py-0.5 text-[11px] font-bold text-white">
                        {sw.swap_date}
                      </span>
                      <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${badge.cls}`}>
                        {badge.label}
                      </span>
                    </div>
                    <div className="text-sm font-bold text-slate-900">
                      {sw.requester_name} ({sw.requester_nik}) ↔ {sw.target_name} ({sw.target_nik})
                    </div>
                    <div className="text-xs text-slate-600">
                      Shift: <b>{sw.requester_shift_name}</b> ({sw.requester_shift_time}) ⇄{' '}
                      <b>{sw.target_shift_name}</b> ({sw.target_shift_time})
                    </div>
                    {sw.reason && <div className="text-xs text-slate-500">Alasan: {sw.reason}</div>}
                    {sw.supervisor_reviewed_by && (
                      <div className="text-[11px] text-blue-700">
                        Tahap 1 disetujui oleh: {sw.supervisor_reviewed_by}
                      </div>
                    )}
                    {sw.hr_reviewed_by && (
                      <div className="text-[11px] text-emerald-700">
                        Final diproses oleh: {sw.hr_reviewed_by}
                      </div>
                    )}
                  </div>

                  {canProcess && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={busyId === sw.id}
                        onClick={() => void handleAction(sw.id, 'approve')}
                        className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                      >
                        <Check className="h-3.5 w-3.5" /> Setujui
                      </button>
                      <button
                        type="button"
                        disabled={busyId === sw.id}
                        onClick={() => void handleAction(sw.id, 'reject')}
                        className="inline-flex items-center gap-1 rounded-xl bg-rose-600 px-3 py-2 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-50"
                      >
                        <X className="h-3.5 w-3.5" /> Tolak
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
