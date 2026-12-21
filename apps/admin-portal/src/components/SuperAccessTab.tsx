import { useCallback, useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { KeyRound, Lock, RefreshCw, ShieldAlert } from 'lucide-react';
import {
  type JobLevel,
  type SuperPermissionKey,
  type SuperPermissions,
  getInitials,
} from '@absensi/shared';
import { CustomCheckbox } from './CustomControls';

interface SuperAccessUser {
  id: number;
  nik: string;
  name: string;
  department: string;
  role: string;
  job_level: JobLevel;
  avatar_color: string;
  is_director: boolean;
  can_access_portal: boolean;
  super_permissions: SuperPermissions;
}

const SUPER_PERM_LABELS: Array<{ key: SuperPermissionKey; label: string }> = [
  { key: 'audit_logs', label: 'Audit Log Sistem' },
  { key: 'attendance_testing', label: 'Hapus & Atur Absen' },
  { key: 'system_maintenance', label: 'Backup DB & Update Sistem' },
  { key: 'kiosk_rotate_key', label: 'Rotasi Kunci Terminal' },
];

const JOB_LABEL: Record<JobLevel, string> = {
  KARYAWAN: 'Karyawan',
  STAFF: 'Staff',
  PIMPINAN_DEPT: 'Pimpinan Dept',
  DIREKTUR_OPS: 'Direktur Operasional',
  DIREKTUR_UTAMA: 'Direktur Utama',
};

export function SuperAccessTab({
  onToast,
  embedded = false,
  refreshSignal = 0,
}: {
  onToast: (msg: string) => void;
  embedded?: boolean;
  refreshSignal?: number;
}) {
  const [rows, setRows] = useState<SuperAccessUser[]>([]);
  const [loading, setLoading] = useState(false);
  const [spinning, setSpinning] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/super-access');
      if (res.ok) setRows(await res.json());
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, refreshSignal]);

  const handleManualRefresh = async () => {
    setSpinning(true);
    await Promise.all([load(), new Promise((r) => setTimeout(r, 600))]);
    setSpinning(false);
  };

  const updateSuperPerms = async (user: SuperAccessUser, nextPerms: SuperPermissions) => {
    setRows((prev) =>
      prev.map((r) => (r.id === user.id ? { ...r, super_permissions: nextPerms } : r))
    );

    const res = await fetch(`/api/super-access/${user.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ super_permissions: nextPerms }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      onToast(data.error || 'Gagal memperbarui otorisasi Super User');
      void load();
      return;
    }
    onToast(`Otorisasi fitur Super User untuk ${user.name} diperbarui`);
  };

  return (
    <div
      className={
        embedded
          ? 'space-y-4 rounded-3xl border-2 border-amber-200/80 bg-amber-50/25 p-4 sm:p-5'
          : 'space-y-4'
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-amber-200/70 bg-white p-5">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-amber-50 text-amber-700 ring-1 ring-amber-200">
            <KeyRound className="h-5 w-5" />
          </span>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-bold text-slate-900">Akses Khusus Super User</h3>
              <span className="inline-flex items-center gap-1 rounded-full bg-slate-900 px-2.5 py-0.5 text-[10px] font-bold text-white">
                <Lock className="h-2.5 w-2.5" />
                Khusus Super User (A001)
              </span>
            </div>
            <p className="mt-0.5 text-xs text-slate-500">
              Berikan fitur khusus Super User ke Direktur atau akun tepercaya. Penerima akses tetap{' '}
              <b>tidak bisa</b> melihat bagian ini maupun mendelegasikan otorisasi yang sama.
            </p>
          </div>
        </div>
        <motion.button
          whileTap={{ scale: 0.96 }}
          type="button"
          onClick={() => void handleManualRefresh()}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-100"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${spinning || loading ? 'animate-spin text-amber-600' : ''}`} />
          Refresh
        </motion.button>
      </div>

      {!embedded && (
        <div className="flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-xs text-amber-900">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <span>
            Hanya Direktur atau akun berstatus aktif di <b>Akses &amp; Role Portal</b> yang dapat
            menerima pendelegasian fitur Super User.
          </span>
        </div>
      )}

      <div className="overflow-hidden rounded-3xl border border-amber-200/70 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
              <tr>
                <th className="px-5 py-3.5 font-semibold">Penerima Kepercayaan</th>
                <th className="px-4 py-3.5 font-semibold">Status Portal</th>
                <th className="px-5 py-3.5 font-semibold">Fitur Khusus Super User yang Diizinkan</th>
                <th className="px-4 py-3.5 text-right font-semibold">Pintasan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {rows.length === 0 && !loading && (
                <tr>
                  <td colSpan={4} className="px-5 py-8 text-center text-xs text-slate-500">
                    Belum ada Direktur atau karyawan dengan akses Portal aktif selain akun Super User.
                  </td>
                </tr>
              )}
              {rows.map((u) => {
                const enabledCount = SUPER_PERM_LABELS.filter((p) => u.super_permissions?.[p.key]).length;
                const allGranted = enabledCount === SUPER_PERM_LABELS.length;
                return (
                  <tr key={u.id} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3.5">
                      <div className="flex items-center gap-2.5">
                        <div
                          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-white"
                          style={{ backgroundColor: u.avatar_color || '#0F172A' }}
                        >
                          {getInitials(u.name)}
                        </div>
                        <div>
                          <div className="font-bold text-slate-900">{u.name}</div>
                          <div className="font-mono-num text-[11px] text-slate-500">
                            {u.nik} • {u.department} •{' '}
                            <span className="font-semibold text-blue-700">
                              {JOB_LABEL[u.job_level || 'KARYAWAN']}
                            </span>
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3.5">
                      {u.is_director ? (
                        <span className="inline-flex items-center rounded-full bg-blue-50 px-2.5 py-1 text-[10px] font-bold text-blue-700 ring-1 ring-blue-200">
                          Direktur (Aktif)
                        </span>
                      ) : u.can_access_portal ? (
                        <span className="inline-flex items-center rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] font-bold text-emerald-700 ring-1 ring-emerald-200">
                          Portal Aktif
                        </span>
                      ) : (
                        <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-semibold text-slate-500">
                          Belum Aktif
                        </span>
                      )}
                    </td>
                    <td className="px-5 py-3.5">
                      <div className="flex flex-wrap gap-2">
                        {SUPER_PERM_LABELS.map((p) => {
                          const checked = Boolean(u.super_permissions?.[p.key]);
                          const disabled = !u.can_access_portal;
                          return (
                            <div
                              key={p.key}
                              className={`inline-flex items-center rounded-xl border px-2.5 py-1 text-[11px] font-semibold transition ${
                                checked
                                  ? 'border-amber-300 bg-amber-50 text-amber-900'
                                  : 'border-slate-200 bg-white text-slate-500'
                              } ${disabled ? 'opacity-50' : 'hover:border-amber-300'}`}
                            >
                              <CustomCheckbox
                                size="sm"
                                disabled={disabled}
                                checked={checked}
                                onChange={(next) => {
                                  const nextPerms: SuperPermissions = {
                                    ...u.super_permissions,
                                    [p.key]: next,
                                  };
                                  void updateSuperPerms(u, nextPerms);
                                }}
                                label={p.label}
                              />
                            </div>
                          );
                        })}
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-right">
                      <button
                        type="button"
                        disabled={!u.can_access_portal}
                        onClick={() => {
                          const nextPerms: SuperPermissions = Object.fromEntries(
                            SUPER_PERM_LABELS.map((p) => [p.key, !allGranted])
                          );
                          void updateSuperPerms(u, nextPerms);
                        }}
                        className={`rounded-xl px-2.5 py-1.5 text-[11px] font-bold transition disabled:opacity-40 ${
                          allGranted
                            ? 'border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100'
                            : 'border border-slate-200 bg-slate-900 text-white hover:bg-slate-800'
                        }`}
                      >
                        {allGranted ? 'Cabut Semua' : 'Beri Semua'}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
