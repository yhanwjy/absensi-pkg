import { useCallback, useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Banknote, Calculator, CheckCircle2, Download, Edit3, FileSpreadsheet, RotateCcw, Send, Sparkles, X } from 'lucide-react';
import { type JobLevel, type Payslip, type SalaryConfig } from '@absensi/shared';
import { CustomMonthPicker, CustomSelect } from './CustomControls';

const JOB_LABEL: Record<JobLevel, string> = {
  KARYAWAN: 'Karyawan',
  STAFF: 'Staff',
  PIMPINAN_DEPT: 'Pimpinan Dept',
  DIREKTUR_OPS: 'Direktur Ops',
  DIREKTUR_UTAMA: 'Direktur Utama',
};

function formatRp(n: number) {
  return new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(
    Number(n || 0)
  );
}

function downloadPayslipHtml(slip: Payslip) {
  const tunjHadir = slip.transport_pay + slip.meal_pay + slip.incentive_pay + slip.other_allowance_pay;
  const html = `<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Slip Gaji ${slip.name} (${slip.month})</title><style>body{font-family:system-ui,-apple-system,sans-serif;background:#f8fafc;color:#0f172a;padding:24px}.card{max-width:560px;margin:0 auto;background:#fff;border:1px solid #e2e8f0;border-radius:16px;padding:24px}h1{margin:0;font-size:20px}p{margin:4px 0;color:#475569;font-size:13px}.row{display:flex;justify-content:space-between;padding:8px 0;border-bottom:1px solid #f1f5f9;font-size:13px}.total{display:flex;justify-content:space-between;padding-top:14px;font-size:16px;font-weight:800;color:#15803d}.btn{margin-top:16px;width:100%;padding:10px;border:0;border-radius:10px;background:#2563eb;color:#fff;font-weight:700;cursor:pointer}@media print{.btn{display:none}}</style></head><body><div class="card"><h1>SLIP GAJI KARYAWAN — PKG</h1><p>Periode: ${slip.month} • Jenis: ${slip.payroll_type}</p><hr style="border:0;border-top:1px solid #e2e8f0;margin:12px 0"><div class="row"><span>Nama / NIK</span><b>${slip.name || ''} (${slip.nik || ''})</b></div><div class="row"><span>Departemen / Jabatan</span><b>${slip.department || ''} • ${slip.role || ''}</b></div><div class="row"><span>Kehadiran / Alpa / Sisa Cuti</span><b>${slip.present_days} hr hadir • ${slip.alpha_days} alpa • Sisa cuti: ${slip.leave_balance_after} hr</b></div><div class="row"><span>Gaji Dasar</span><b>${formatRp(slip.base_pay)}</b></div><div class="row"><span>Tunjangan Transport (${slip.present_days} hr)</span><b>${formatRp(slip.transport_pay)}</b></div><div class="row"><span>Uang Makan (${slip.present_days} hr)</span><b>${formatRp(slip.meal_pay)}</b></div><div class="row"><span>Insentif (${slip.present_days} hr)</span><b>${formatRp(slip.incentive_pay)}</b></div><div class="row"><span>Tunjangan Lain</span><b>${formatRp(slip.other_allowance_pay)}</b></div><div class="row"><span>Total Tunjangan</span><b>${formatRp(tunjHadir)}</b></div><div class="row"><span>Lembur (${(slip.approved_overtime_minutes / 60).toFixed(1)} jam)</span><b>${formatRp(slip.overtime_pay)}</b></div><div class="row"><span>Potongan</span><b>-${formatRp(slip.deduction_pay)}</b></div><div class="total"><span>TOTAL DITERIMA</span><span>${formatRp(slip.total_pay)}</span></div>${slip.notes ? `<p style="margin-top:10px">Catatan: ${slip.notes}</p>` : ''}<p style="margin-top:12px;font-size:11px;color:#64748b">Status: ${slip.status === 'published' ? 'Terbit' : 'Draft'} ${slip.published_by ? `• Oleh: ${slip.published_by}` : ''}</p><button class="btn" onclick="window.print()">Cetak / Simpan sebagai PDF</button></div></body></html>`;
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `Slip-Gaji-${slip.nik || slip.employee_id}-${slip.month}.html`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function PayrollTab({ onToast }: { onToast: (msg: string) => void }) {
  const [subTab, setSubTab] = useState<'slips' | 'config'>('slips');
  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [salaries, setSalaries] = useState<SalaryConfig[]>([]);
  const [slips, setSlips] = useState<Payslip[]>([]);
  const [editingSal, setEditingSal] = useState<SalaryConfig | null>(null);
  const [editingSlip, setEditingSlip] = useState<Payslip | null>(null);
  const [busy, setBusy] = useState(false);

  const loadSalaries = useCallback(async () => {
    const res = await fetch('/api/salaries');
    if (res.ok) setSalaries(await res.json());
  }, []);

  const loadSlips = useCallback(async () => {
    const res = await fetch(`/api/payslips?month=${encodeURIComponent(month)}`);
    if (res.ok) setSlips(await res.json());
  }, [month]);

  useEffect(() => {
    void loadSalaries();
  }, [loadSalaries]);

  useEffect(() => {
    void loadSlips();
  }, [loadSlips]);

  const handleSaveSalary = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSal) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/salaries/${editingSal.employee_id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(editingSal),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        onToast(data.error || 'Gagal menyimpan komponen gaji');
        return;
      }
      setEditingSal(null);
      onToast(`Gaji ${editingSal.name} disimpan`);
      void loadSalaries();
    } finally {
      setBusy(false);
    }
  };

  const handleGenerateSlips = async () => {
    setBusy(true);
    try {
      const res = await fetch('/api/payslips/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ month }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        onToast(data.error || 'Gagal menghitung slip gaji');
        return;
      }
      onToast(`${data.count} slip gaji bulan ${month} dihitung`);
      void loadSlips();
    } finally {
      setBusy(false);
    }
  };

  const handlePublishSlip = async (slip: Payslip) => {
    const res = await fetch(`/api/payslips/${slip.id}/publish`, { method: 'POST' });
    if (res.ok) {
      onToast(`Slip gaji ${slip.name} diterbitkan ke HP karyawan`);
      void loadSlips();
    }
  };

  const handleUnpublishSlip = async (slip: Payslip) => {
    const res = await fetch(`/api/payslips/${slip.id}/unpublish`, { method: 'POST' });
    if (res.ok) {
      onToast(`Slip gaji ${slip.name} dikembalikan ke status Draft`);
      void loadSlips();
    } else {
      const data = await res.json().catch(() => ({}));
      onToast(data.error || 'Gagal mengembalikan slip gaji ke Draft');
    }
  };

  const handleExportExcel = async () => {
    setBusy(true);
    try {
      const res = await fetch(`/api/payslips/export-xlsx?month=${encodeURIComponent(month)}`);
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        onToast(d.error || 'Gagal mengunduh rekap gaji Excel');
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `rekap-gaji-pkg-${month}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      onToast(`Rekap gaji Excel bulan ${month} diunduh`);
    } finally {
      setBusy(false);
    }
  };

  const handlePublishAll = async () => {
    setBusy(true);
    try {
      const res = await fetch('/api/payslips/publish-month', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ month }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        onToast(`${data.count || 0} slip gaji bulan ${month} diterbitkan ke HP karyawan`);
        void loadSlips();
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSaveSlipEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSlip) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/payslips/${editingSlip.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          incentive_pay: editingSlip.incentive_pay,
          other_allowance_pay: editingSlip.other_allowance_pay,
          deduction_pay: editingSlip.deduction_pay,
          notes: editingSlip.notes,
        }),
      });
      if (res.ok) {
        setEditingSlip(null);
        onToast('Penyesuaian slip gaji disimpan');
        void loadSlips();
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-slate-200 bg-white p-5">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setSubTab('slips')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition ${
              subTab === 'slips' ? 'bg-[#0F172A] text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            <Calculator className="h-3.5 w-3.5" />
            Slip Gaji Bulanan (Tgl 1–Akhir Bulan)
          </button>
          <button
            type="button"
            onClick={() => setSubTab('config')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition ${
              subTab === 'config' ? 'bg-[#0F172A] text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            <Banknote className="h-3.5 w-3.5" />
            Atur Gaji &amp; Tunjangan
          </button>
        </div>

        <p className="text-[11px] text-slate-500">
          Otomatis hanya menampilkan karyawan dengan jabatan di bawah level Anda (atau semua bagi Direktur Utama).
        </p>
      </div>

      {subTab === 'config' && (
        <div className="overflow-hidden rounded-3xl border border-slate-200 bg-white">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
                <tr>
                  <th className="px-5 py-3.5 font-semibold">Karyawan &amp; Jabatan</th>
                  <th className="px-3 py-3.5 font-semibold">Jenis</th>
                  <th className="px-3 py-3.5 font-semibold">Gaji Dasar</th>
                  <th className="px-3 py-3.5 font-semibold">Transport /hr</th>
                  <th className="px-3 py-3.5 font-semibold">Makan /hr</th>
                  <th className="px-3 py-3.5 font-semibold">Insentif /hr</th>
                  <th className="px-3 py-3.5 font-semibold">Lembur /jam</th>
                  <th className="px-5 py-3.5 text-right font-semibold">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {salaries.map((s) => (
                  <tr key={s.employee_id} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3.5">
                      <div className="font-bold text-slate-900">{s.name}</div>
                      <div className="font-mono-num text-[11px] text-slate-500">
                        {s.nik} • {s.department} • {JOB_LABEL[s.job_level || 'KARYAWAN']}
                      </div>
                    </td>
                    <td className="px-3 py-3.5">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                          s.payroll_type === 'HARIAN'
                            ? 'bg-amber-50 text-amber-800 ring-1 ring-amber-200'
                            : s.payroll_type === 'BORONGAN'
                              ? 'bg-violet-50 text-violet-800 ring-1 ring-violet-200'
                              : 'bg-blue-50 text-blue-800 ring-1 ring-blue-200'
                        }`}
                      >
                        {s.payroll_type === 'HARIAN' ? 'Harian' : s.payroll_type === 'BORONGAN' ? 'Borongan' : 'Bulanan'}
                      </span>
                    </td>
                    <td className="font-mono-num px-3 py-3.5 font-bold text-slate-900">
                      {formatRp(s.base_salary)}
                    </td>
                    <td className="font-mono-num px-3 py-3.5 text-slate-700">{formatRp(s.transport_allowance)}</td>
                    <td className="font-mono-num px-3 py-3.5 text-slate-700">{formatRp(s.meal_allowance)}</td>
                    <td className="font-mono-num px-3 py-3.5 text-slate-700">{formatRp(s.incentive_allowance)}</td>
                    <td className="font-mono-num px-3 py-3.5 text-slate-700">{formatRp(s.overtime_hourly_rate)}</td>
                    <td className="px-5 py-3.5 text-right">
                      <button
                        type="button"
                        onClick={() => setEditingSal({ ...s })}
                        className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <Edit3 className="h-3 w-3" />
                        Atur Gaji
                      </button>
                    </td>
                  </tr>
                ))}
                {salaries.length === 0 && (
                  <tr>
                    <td colSpan={8} className="px-5 py-10 text-center text-xs text-slate-400">
                      Tidak ada karyawan di bawah level Anda untuk diatur gajinya.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {subTab === 'slips' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-slate-200 bg-white p-4">
            <div className="flex flex-wrap items-center gap-2.5">
              <CustomMonthPicker value={month} onChange={setMonth} />
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleGenerateSlips()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-blue-700 disabled:opacity-60"
              >
                <Sparkles className="h-3.5 w-3.5" />
                Hitung Penggajian Bulan Ini
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleExportExcel()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
              >
                <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600" />
                Export Excel
              </button>
            </div>
            {slips.some((s) => s.status === 'draft') && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handlePublishAll()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-60"
              >
                <Send className="h-3.5 w-3.5" />
                Terbitkan Semua ke HP
              </button>
            )}
          </div>

          <div className="overflow-hidden rounded-3xl border border-slate-200 bg-white">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
                  <tr>
                    <th className="px-5 py-3.5 font-semibold">Karyawan</th>
                    <th className="px-3 py-3.5 font-semibold">Hadir / Alpa</th>
                    <th className="px-3 py-3.5 font-semibold">Sisa Cuti</th>
                    <th className="px-3 py-3.5 font-semibold">Gaji Dasar</th>
                    <th className="px-3 py-3.5 font-semibold">Tunjangan (× Hadir)</th>
                    <th className="px-3 py-3.5 font-semibold">Lembur</th>
                    <th className="px-3 py-3.5 font-semibold">Total Diterima</th>
                    <th className="px-3 py-3.5 font-semibold">Status Slip</th>
                    <th className="px-5 py-3.5 text-right font-semibold">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {slips.map((sl) => {
                    const tunjTotal = sl.transport_pay + sl.meal_pay + sl.incentive_pay + sl.other_allowance_pay;
                    return (
                      <tr key={sl.id} className="hover:bg-slate-50/70">
                        <td className="px-5 py-3.5">
                          <div className="font-bold text-slate-900">{sl.name}</div>
                          <div className="font-mono-num text-[11px] text-slate-500">
                            {sl.nik} • {sl.payroll_type === 'HARIAN' ? 'Harian' : sl.payroll_type === 'BORONGAN' ? 'Borongan' : 'Bulanan'}
                          </div>
                        </td>
                        <td className="font-mono-num px-3 py-3.5">
                          <span className="font-bold text-slate-900">{sl.present_days} hr</span>
                          {sl.alpha_days > 0 && (
                            <span className="ml-1.5 rounded bg-rose-50 px-1.5 py-0.5 text-[10px] font-bold text-rose-700">
                              Alpa {sl.alpha_days}
                            </span>
                          )}
                        </td>
                        <td className="font-mono-num px-3 py-3.5">
                          <span
                            className={`font-bold ${
                              sl.leave_balance_after < 0 ? 'text-rose-600' : 'text-slate-700'
                            }`}
                          >
                            {sl.leave_balance_after} hari
                          </span>
                        </td>
                        <td className="font-mono-num px-3 py-3.5 font-semibold text-slate-900">
                          {formatRp(sl.base_pay)}
                        </td>
                        <td className="font-mono-num px-3 py-3.5 text-slate-700">{formatRp(tunjTotal)}</td>
                        <td className="font-mono-num px-3 py-3.5 text-blue-700">
                          {formatRp(sl.overtime_pay)}
                          {sl.approved_overtime_minutes > 0 && (
                            <div className="text-[10px] text-slate-400">
                              {(sl.approved_overtime_minutes / 60).toFixed(1)} jam
                            </div>
                          )}
                        </td>
                        <td className="font-mono-num px-3 py-3.5 font-extrabold text-emerald-700">
                          {formatRp(sl.total_pay)}
                        </td>
                        <td className="px-3 py-3.5">
                          {sl.status === 'published' ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[10px] font-bold text-emerald-800 ring-1 ring-emerald-200">
                              <CheckCircle2 className="h-3 w-3" />
                              Terbit
                            </span>
                          ) : (
                            <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-[10px] font-bold text-amber-800 ring-1 ring-amber-200">
                              Draft
                            </span>
                          )}
                        </td>
                        <td className="px-5 py-3.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => downloadPayslipHtml(sl)}
                              title="Unduh / Cetak Slip"
                              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                            >
                              <Download className="h-3 w-3 text-blue-600" />
                              Slip
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingSlip({ ...sl })}
                              className="rounded-xl border border-slate-200 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                            >
                              Sesuaikan
                            </button>
                            {sl.status !== 'published' ? (
                              <button
                                type="button"
                                onClick={() => void handlePublishSlip(sl)}
                                className="rounded-xl bg-blue-600 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-blue-700"
                              >
                                Terbitkan
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => void handleUnpublishSlip(sl)}
                                title="Kembalikan ke Draft"
                                className="inline-flex items-center gap-1 rounded-xl border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] font-bold text-amber-800 hover:bg-amber-100"
                              >
                                <RotateCcw className="h-3 w-3" />
                                Draft
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {slips.length === 0 && (
                    <tr>
                      <td colSpan={9} className="px-5 py-10 text-center text-xs text-slate-400">
                        Belum ada slip gaji dihitung untuk bulan {month}. Klik &quot;Hitung Penggajian Bulan Ini&quot;.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: Atur Gaji Karyawan */}
      <AnimatePresence>
        {editingSal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/45 p-4 backdrop-blur-xs"
          >
            <motion.form
              onSubmit={handleSaveSalary}
              initial={{ scale: 0.96, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.96, opacity: 0 }}
              className="w-full max-w-md space-y-3 rounded-3xl border border-slate-200 bg-white p-6 text-xs shadow-2xl"
            >
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-base font-bold text-slate-900">Atur Komponen Gaji</h3>
                  <p className="font-mono-num text-[11px] text-slate-500">
                    {editingSal.name} ({editingSal.nik}) • {JOB_LABEL[editingSal.job_level || 'KARYAWAN']}
                  </p>
                </div>
                <button type="button" onClick={() => setEditingSal(null)} className="rounded-lg p-1 text-slate-400">
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] font-semibold text-slate-600">Jenis Penggajian</label>
                  <CustomSelect
                    value={
                      editingSal.payroll_type === 'HARIAN'
                        ? 'HARIAN'
                        : editingSal.payroll_type === 'BORONGAN'
                          ? 'BORONGAN'
                          : 'BULANAN'
                    }
                    onChange={(val) => setEditingSal({ ...editingSal, payroll_type: val as 'BULANAN' | 'HARIAN' | 'BORONGAN' })}
                    className="mt-1 w-full"
                    options={[
                      { value: 'BULANAN', label: 'Bulanan (Tetap/Bulan)' },
                      { value: 'HARIAN', label: 'Harian (Per Kehadiran)' },
                      { value: 'BORONGAN', label: 'Borongan (Output/Target)' },
                    ]}
                  />
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-slate-600">
                    {editingSal.payroll_type === 'HARIAN' ? 'Upah Dasar / Hari (Rp)' : editingSal.payroll_type === 'BORONGAN' ? 'Upah Borongan Dasar (Rp)' : 'Gaji Pokok / Bulan (Rp)'}
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={editingSal.base_salary}
                    onChange={(e) => setEditingSal({ ...editingSal, base_salary: Number(e.target.value) })}
                    className="font-mono-num mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-slate-900"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] font-semibold text-slate-600">Transport / Hari Hadir</label>
                  <input
                    type="number"
                    min={0}
                    value={editingSal.transport_allowance}
                    onChange={(e) => setEditingSal({ ...editingSal, transport_allowance: Number(e.target.value) })}
                    className="font-mono-num mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-slate-900"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-slate-600">Uang Makan / Hari Hadir</label>
                  <input
                    type="number"
                    min={0}
                    value={editingSal.meal_allowance}
                    onChange={(e) => setEditingSal({ ...editingSal, meal_allowance: Number(e.target.value) })}
                    className="font-mono-num mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-slate-900"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-slate-600">Insentif / Hari Hadir</label>
                  <input
                    type="number"
                    min={0}
                    value={editingSal.incentive_allowance}
                    onChange={(e) => setEditingSal({ ...editingSal, incentive_allowance: Number(e.target.value) })}
                    className="font-mono-num mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-slate-900"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-slate-600">Tunjangan Lain / Hari</label>
                  <input
                    type="number"
                    min={0}
                    value={editingSal.other_allowance}
                    onChange={(e) => setEditingSal({ ...editingSal, other_allowance: Number(e.target.value) })}
                    className="font-mono-num mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-slate-900"
                  />
                </div>
              </div>

              <div>
                <label className="text-[11px] font-semibold text-slate-600">Tarif Lembur / Jam (Rp)</label>
                <input
                  type="number"
                  min={0}
                  value={editingSal.overtime_hourly_rate}
                  onChange={(e) => setEditingSal({ ...editingSal, overtime_hourly_rate: Number(e.target.value) })}
                  className="font-mono-num mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-slate-900"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setEditingSal(null)} className="rounded-xl border border-slate-200 px-4 py-2 font-semibold text-slate-600">
                  Batal
                </button>
                <button type="submit" disabled={busy} className="rounded-xl bg-blue-600 px-4 py-2 font-semibold text-white hover:bg-blue-700">
                  Simpan Gaji
                </button>
              </div>
            </motion.form>
          </motion.div>
        )}
      </AnimatePresence>

      {/* MODAL: Sesuaikan Slip Gaji */}
      <AnimatePresence>
        {editingSlip && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/45 p-4 backdrop-blur-xs"
          >
            <motion.form
              onSubmit={handleSaveSlipEdit}
              initial={{ scale: 0.96, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.96, opacity: 0 }}
              className="w-full max-w-md space-y-3 rounded-3xl border border-slate-200 bg-white p-6 text-xs shadow-2xl"
            >
              <h3 className="text-base font-bold text-slate-900">
                Sesuaikan Slip Gaji — {editingSlip.name}
              </h3>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="text-[11px] font-semibold text-slate-600">Insentif Total</label>
                  <input
                    type="number"
                    min={0}
                    value={editingSlip.incentive_pay}
                    onChange={(e) => setEditingSlip({ ...editingSlip, incentive_pay: Number(e.target.value) })}
                    className="font-mono-num mt-1 w-full rounded-xl border border-slate-200 px-2.5 py-2"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-slate-600">Tunj. Lain Total</label>
                  <input
                    type="number"
                    min={0}
                    value={editingSlip.other_allowance_pay}
                    onChange={(e) => setEditingSlip({ ...editingSlip, other_allowance_pay: Number(e.target.value) })}
                    className="font-mono-num mt-1 w-full rounded-xl border border-slate-200 px-2.5 py-2"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-slate-600">Potongan</label>
                  <input
                    type="number"
                    min={0}
                    value={editingSlip.deduction_pay}
                    onChange={(e) => setEditingSlip({ ...editingSlip, deduction_pay: Number(e.target.value) })}
                    className="font-mono-num mt-1 w-full rounded-xl border border-slate-200 px-2.5 py-2"
                  />
                </div>
              </div>
              <div>
                <label className="text-[11px] font-semibold text-slate-600">Catatan Slip</label>
                <textarea
                  rows={2}
                  value={editingSlip.notes || ''}
                  onChange={(e) => setEditingSlip({ ...editingSlip, notes: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setEditingSlip(null)} className="rounded-xl border border-slate-200 px-4 py-2 font-semibold text-slate-600">
                  Batal
                </button>
                <button type="submit" disabled={busy} className="rounded-xl bg-blue-600 px-4 py-2 font-semibold text-white hover:bg-blue-700">
                  Simpan
                </button>
              </div>
            </motion.form>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
