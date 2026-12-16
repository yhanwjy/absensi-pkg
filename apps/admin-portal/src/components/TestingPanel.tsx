import { useMemo, useState } from 'react';
import { RotateCcw, Save, Search, Trash2, Unlock, Wrench } from 'lucide-react';
import {
  type AppSettings,
  type AttendanceRecord,
  formatIndonesianDate,
  useFastQuery,
} from '@absensi/shared';

interface TestingPanelProps {
  settings: AppSettings | undefined;
  onRefreshAll: () => void;
  onToast: (msg: string) => void;
}

export function TestingPanel({ settings, onRefreshAll, onToast }: TestingPanelProps) {
  const [scope, setScope] = useState<'today' | 'all'>('today');
  const [search, setSearch] = useState('');
  const [drafts, setDrafts] = useState<
    Record<number, { clock_in: string; clock_out: string; status: AttendanceRecord['status'] }>
  >({});

  const todayIso = useMemo(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }, []);

  const url =
    scope === 'today' ? `/api/attendance?date=${todayIso}&limit=100` : `/api/attendance?limit=150`;

  const { data: records = [], refresh } = useFastQuery<AttendanceRecord[]>(
    `att:testing:${scope}`,
    url
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return records;
    return records.filter(
      (r) =>
        (r.name || '').toLowerCase().includes(q) ||
        (r.nik || '').toLowerCase().includes(q) ||
        r.date.includes(q)
    );
  }, [records, search]);

  const getDraft = (row: AttendanceRecord) => {
    return (
      drafts[row.id] || {
        clock_in: row.clock_in || '',
        clock_out: row.clock_out || '',
        status: row.status,
      }
    );
  };

  const updateDraft = (
    id: number,
    row: AttendanceRecord,
    patch: Partial<{ clock_in: string; clock_out: string; status: AttendanceRecord['status'] }>
  ) => {
    const cur = getDraft(row);
    setDrafts((prev) => ({ ...prev, [id]: { ...cur, ...patch } }));
  };

  const handleSaveTime = async (row: AttendanceRecord) => {
    const d = getDraft(row);
    const res = await fetch(`/api/attendance/${row.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        clock_in: d.clock_in.trim(),
        clock_out: d.clock_out.trim(),
        status: d.status,
        notes: 'Diubah via Halaman Testing',
      }),
    });
    if (res.ok) {
      onToast(`Jam absen ${row.name} (${row.date}) diperbarui`);
      void refresh();
      onRefreshAll();
    }
  };

  const handleClearCheckout = async (row: AttendanceRecord) => {
    const d = getDraft(row);
    setDrafts((prev) => ({ ...prev, [row.id]: { ...d, clock_out: '' } }));
    const res = await fetch(`/api/attendance/${row.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        clock_in: d.clock_in.trim(),
        clock_out: '',
        status: d.status,
      }),
    });
    if (res.ok) {
      onToast(`Jam pulang ${row.name} dikosongkan — siap tes Scan #2`);
      void refresh();
      onRefreshAll();
    }
  };

  const handleDelete = async (row: AttendanceRecord) => {
    const res = await fetch(`/api/attendance/${row.id}`, { method: 'DELETE' });
    if (res.ok) {
      onToast(`Absen ${row.name} (${row.date}) dihapus`);
      void refresh();
      onRefreshAll();
    }
  };

  const applyTimePreset = async (mode: 'open' | 'standard') => {
    const payload =
      mode === 'open'
        ? {
            lock_checkout_to_shift: 'false',
            min_scan_gap_minutes: '0',
          }
        : {
            lock_checkout_to_shift: 'true',
            min_scan_gap_minutes: '30',
          };

    await fetch('/api/settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    onToast(
      mode === 'open'
        ? 'Kunci jam pulang shift dibuka & jeda 0 menit untuk testing'
        : 'Jam pulang dikembalikan mengikuti Shift masing-masing karyawan (jeda 30 mnt)'
    );
    onRefreshAll();
  };

  return (
    <div className="space-y-6">
      {/* Banner Testing + Preset Kunci Jam */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-amber-200 bg-amber-50/70 p-5">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#1F1629] text-[#E26D2A]">
            <Wrench className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-[#1F1629]">
              Halaman Testing Sementara (Hapus & Rubah Jam Absen)
            </h2>
            <p className="mt-0.5 text-xs text-[#57534E]">
              Aturan saat ini:{' '}
              <span className="font-bold text-[#1F1629]">
                {settings?.lock_checkout_to_shift === 'false'
                  ? 'Bebas (Mode Test)'
                  : 'Kunci Pulang Sesuai Shift Karyawan'}
              </span>{' '}
              • Jeda{' '}
              <span className="font-mono-num font-bold">
                {settings?.min_scan_gap_minutes || '30'} mnt
              </span>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => void applyTimePreset('open')}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#1F1629] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#312340]"
          >
            <Unlock className="h-3.5 w-3.5 text-[#E26D2A]" />
            Buka Jam & Jeda 0 Menit (Mode Test)
          </button>
          <button
            onClick={() => void applyTimePreset('standard')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#E6E1D6] bg-white px-3.5 py-2 text-xs font-semibold text-[#1C1917] hover:bg-[#FAF9F6]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Standar Kantor
          </button>
        </div>
      </div>

      {/* Tabel Edit Jam & Hapus Absen */}
      <div className="rounded-3xl border border-[#E6E1D6] bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EFECE4] p-5">
          <div className="flex items-center gap-2">
            <button
              onClick={() => setScope('today')}
              className={`rounded-xl px-3.5 py-1.5 text-xs font-bold transition ${
                scope === 'today'
                  ? 'bg-[#1F1629] text-white'
                  : 'border border-[#E6E1D6] bg-[#FAF9F6] text-[#57534E]'
              }`}
            >
              Absen Hari Ini
            </button>
            <button
              onClick={() => setScope('all')}
              className={`rounded-xl px-3.5 py-1.5 text-xs font-bold transition ${
                scope === 'all'
                  ? 'bg-[#1F1629] text-white'
                  : 'border border-[#E6E1D6] bg-[#FAF9F6] text-[#57534E]'
              }`}
            >
              Semua Riwayat
            </button>
          </div>

          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#A8A29E]" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nama, NIK, tanggal..."
              className="w-60 rounded-xl border border-[#E6E1D6] bg-[#FAF9F6] py-1.5 pl-8 pr-3 text-xs text-[#1C1917] outline-none"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#EFECE4] bg-[#FAF9F6] text-[#78716C]">
              <tr>
                <th className="px-5 py-3.5 font-semibold">Tanggal</th>
                <th className="px-5 py-3.5 font-semibold">Karyawan</th>
                <th className="px-5 py-3.5 font-semibold">Jam Masuk</th>
                <th className="px-5 py-3.5 font-semibold">Jam Pulang</th>
                <th className="px-5 py-3.5 font-semibold">Status</th>
                <th className="px-5 py-3.5 text-right font-semibold">Aksi Testing</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFECE4]">
              {filtered.map((row) => {
                const d = getDraft(row);
                return (
                  <tr key={row.id} className="hover:bg-[#FAF9F6]">
                    <td className="font-mono-num whitespace-nowrap px-5 py-3 text-[#57534E]">
                      {formatIndonesianDate(row.date)}
                    </td>
                    <td className="px-5 py-3">
                      <div className="font-bold text-[#1C1917]">{row.name}</div>
                      <div className="font-mono-num text-[11px] text-[#78716C]">{row.nik}</div>
                    </td>
                    <td className="px-5 py-3">
                      <input
                        value={d.clock_in}
                        onChange={(e) => updateDraft(row.id, row, { clock_in: e.target.value })}
                        placeholder="08:30:00"
                        className="font-mono-num w-28 rounded-lg border border-[#E6E1D6] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#1F1629]"
                      />
                    </td>
                    <td className="px-5 py-3">
                      <input
                        value={d.clock_out}
                        onChange={(e) => updateDraft(row.id, row, { clock_out: e.target.value })}
                        placeholder="Kosong"
                        className="font-mono-num w-28 rounded-lg border border-[#E6E1D6] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#1F1629]"
                      />
                    </td>
                    <td className="px-5 py-3">
                      <select
                        value={d.status}
                        onChange={(e) =>
                          updateDraft(row.id, row, {
                            status: e.target.value as AttendanceRecord['status'],
                          })
                        }
                        className="rounded-lg border border-[#E6E1D6] bg-white px-2 py-1.5 text-xs text-[#1C1917]"
                      >
                        <option value="Hadir">Hadir</option>
                        <option value="Terlambat">Terlambat</option>
                        <option value="Izin">Izin</option>
                        <option value="Cuti">Cuti</option>
                      </select>
                    </td>
                    <td className="px-5 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          onClick={() => void handleSaveTime(row)}
                          className="inline-flex items-center gap-1 rounded-lg bg-[#1F1629] px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-[#312340]"
                        >
                          <Save className="h-3 w-3 text-[#E26D2A]" />
                          Simpan Jam
                        </button>
                        {row.clock_out && (
                          <button
                            onClick={() => void handleClearCheckout(row)}
                            title="Kosongkan jam pulang untuk tes Scan #2"
                            className="inline-flex items-center gap-1 rounded-lg border border-[#E6E1D6] bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#57534E] hover:bg-[#F5F3EE]"
                          >
                            Reset Pulang
                          </button>
                        )}
                        <button
                          onClick={() => void handleDelete(row)}
                          className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] font-semibold text-rose-700 hover:bg-rose-100"
                        >
                          <Trash2 className="h-3 w-3" />
                          Hapus
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-xs text-[#A8A29E]">
                    Belum ada data absensi untuk filter ini.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
