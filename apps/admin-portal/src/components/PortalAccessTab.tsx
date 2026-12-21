import { useCallback, useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Lock, RefreshCw, ShieldCheck } from 'lucide-react';
import { type JobLevel, type PortalPermissionKey, type PortalPermissions, getInitials } from '@absensi/shared';
import { CustomCheckbox } from './CustomControls';
import { SuperAccessTab } from './SuperAccessTab';

interface PortalAccessUser {
  id: number;
  nik: string;
  name: string;
  department: string;
  role: string;
  job_level: JobLevel;
  avatar_color: string;
  is_director: boolean;
  is_super_admin?: boolean;
  can_access_portal: boolean;
  portal_permissions: PortalPermissions;
}

const PERM_LABELS: Array<{ key: PortalPermissionKey; label: string }> = [
  { key: 'attendance', label: 'Absensi & Rekap' },
  { key: 'overtime', label: 'Data Lemburan' },
  { key: 'requests', label: 'Cuti, Izin & Sakit' },
  { key: 'employees', label: 'Karyawan & Departemen' },
  { key: 'shifts_locations', label: 'Shift, Lokasi & Pengaturan' },
  { key: 'payroll', label: 'Gaji & Terbitkan Slip' },
];

const JOB_LABEL: Record<JobLevel, string> = {
  KARYAWAN: 'Karyawan',
  STAFF: 'Staff',
  PIMPINAN_DEPT: 'Pimpinan Dept',
  DIREKTUR_OPS: 'Direktur Operasional',
  DIREKTUR_UTAMA: 'Direktur Utama',
};

export function PortalAccessTab({
  onToast,
  isSuperAdmin = false,
}: {
  onToast: (msg: string) => void;
  isSuperAdmin?: boolean;
}) {
  const [rows, setRows] = useState<PortalAccessUser[]>([]);
  const [loading, setLoading] = useState(false);
  const [spinning, setSpinning] = useState(false);
  const [superRefreshTick, setSuperRefreshTick] = useState(0);

  const handleManualRefresh = async () => {
    setSpinning(true);
    setSuperRefreshTick((t) => t + 1);
    await Promise.all([load(), new Promise((r) => setTimeout(r, 600))]);
    setSpinning(false);
  };

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/portal-access');
      if (res.ok) setRows(await res.json());
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const updateAccess = async (
    user: PortalAccessUser,
    patch: { can_access_portal?: boolean; portal_permissions?: PortalPermissions }
  ) => {
    const nextRows = rows.map((r) =>
      r.id === user.id
        ? {
            ...r,
            can_access_portal: patch.can_access_portal ?? r.can_access_portal,
            portal_permissions: patch.portal_permissions ?? r.portal_permissions,
          }
        : r
    );
    setRows(nextRows);

    const res = await fetch(`/api/portal-access/${user.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      onToast(data.error || 'Gagal memperbarui hak akses portal');
      void load();
      return;
    }
    onToast(`Akses portal ${user.name} diperbarui`);
    if (patch.can_access_portal !== undefined) {
      setSuperRefreshTick((t) => t + 1);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-slate-200 bg-white p-5">
        <div className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-2xl bg-blue-50 text-blue-600">
            <ShieldCheck className="h-4 w-4" />
          </span>
          <div>
            <h3 className="text-sm font-bold text-slate-900">Akses &amp; Role Portal</h3>
            <p className="text-xs text-slate-500">Khusus Direktur dan karyawan berstatus Admin Terminal.</p>
          </div>
        </div>
        <motion.button
          whileTap={{ scale: 0.96 }}
          type="button"
          onClick={() => void handleManualRefresh()}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-100"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${spinning || loading ? 'animate-spin text-blue-600' : ''}`} />
          Refresh
        </motion.button>
      </div>

      <div className="overflow-hidden rounded-3xl border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
              <tr>
                <th className="px-5 py-3.5 font-semibold">Karyawan &amp; Level</th>
                <th className="px-4 py-3.5 font-semibold">Buka Portal</th>
                <th className="px-5 py-3.5 font-semibold">Batasan Fitur yang Diizinkan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {rows.length === 0 && !loading && (
                <tr>
                  <td colSpan={3} className="px-5 py-8 text-center text-xs text-slate-500">
                    Belum ada karyawan dengan checklist <b>Admin Terminal</b>. Aktifkan di menu <b>Karyawan &amp; Wajah</b> terlebih dahulu.
                  </td>
                </tr>
              )}
              {rows.map((u) => {
                const lockedDirector = u.is_director && !u.is_super_admin && !isSuperAdmin;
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
                          <div className="font-bold text-slate-900">
                            {u.name}
                            {u.is_super_admin && (
                              <span className="ml-1.5 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                                Role Karyawan A001
                              </span>
                            )}
                          </div>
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
                      {lockedDirector ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-slate-900 px-2.5 py-1 text-[10px] font-bold text-white">
                          <Lock className="h-3 w-3" />
                          Khusus Super User
                        </span>
                      ) : (
                        <CustomCheckbox
                          checked={Boolean(u.can_access_portal)}
                          onChange={(next) => void updateAccess(u, { can_access_portal: next })}
                          label={
                            <span
                              className={`text-[11px] font-bold ${
                                u.can_access_portal ? 'text-blue-700' : 'text-slate-400'
                              }`}
                            >
                              {u.can_access_portal ? 'Diizinkan' : 'Tidak'}
                            </span>
                          }
                        />
                      )}
                    </td>
                    <td className="px-5 py-3.5">
                      <div className="flex flex-wrap gap-2">
                        {PERM_LABELS.map((p) => {
                          const checked = lockedDirector || Boolean(u.portal_permissions?.[p.key]);
                          const disabled = lockedDirector || !u.can_access_portal;
                          return (
                            <div
                              key={p.key}
                              className={`inline-flex items-center rounded-xl border px-2.5 py-1 text-[11px] font-semibold transition ${
                                checked
                                  ? 'border-blue-200 bg-blue-50 text-blue-800'
                                  : 'border-slate-200 bg-white text-slate-500'
                              } ${disabled ? 'opacity-60' : 'hover:border-blue-300'}`}
                            >
                              <CustomCheckbox
                                size="sm"
                                disabled={disabled}
                                checked={checked}
                                onChange={(next) => {
                                  const nextPerms: PortalPermissions = {
                                    ...u.portal_permissions,
                                    [p.key]: next,
                                  };
                                  void updateAccess(u, { portal_permissions: nextPerms });
                                }}
                                label={p.label}
                              />
                            </div>
                          );
                        })}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {isSuperAdmin && (
        <div className="pt-2">
          <SuperAccessTab onToast={onToast} embedded refreshSignal={superRefreshTick} />
        </div>
      )}
    </div>
  );
}
