import { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Edit3, Megaphone, Pin, Plus, RefreshCw, Trash2, X } from 'lucide-react';
import { type Announcement, type AnnouncementCategory } from '@absensi/shared';
import { CustomCheckbox, CustomDatePicker, CustomSelect } from './CustomControls';

const CATEGORY_META: Record<AnnouncementCategory, { label: string; cls: string }> = {
  INFO: { label: 'Info Umum', cls: 'bg-blue-50 text-blue-700 ring-1 ring-blue-200' },
  PENTING: { label: 'Penting', cls: 'bg-rose-50 text-rose-700 ring-1 ring-rose-200' },
  LIBUR: { label: 'Hari Libur', cls: 'bg-amber-50 text-amber-800 ring-1 ring-amber-200' },
  PAYROLL: { label: 'Gaji & Slip', cls: 'bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200' },
};

interface AnnouncementForm {
  id?: number;
  title: string;
  content: string;
  category: AnnouncementCategory;
  is_pinned: boolean;
  is_active: boolean;
  expires_at: string;
}

const EMPTY_FORM: AnnouncementForm = {
  title: '',
  content: '',
  category: 'INFO',
  is_pinned: false,
  is_active: true,
  expires_at: '',
};

export function AnnouncementsTab({ onToast }: { onToast: (msg: string) => void }) {
  const [rows, setRows] = useState<Announcement[]>([]);
  const [loading, setLoading] = useState(false);
  const [spinning, setSpinning] = useState(false);
  const [showModal, setShowModal] = useState(false);
  const [form, setForm] = useState<AnnouncementForm>(EMPTY_FORM);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/announcements?all=1');
      if (res.ok) setRows(await res.json());
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleRefresh = async () => {
    setSpinning(true);
    await Promise.all([load(), new Promise((r) => setTimeout(r, 500))]);
    setSpinning(false);
  };

  const openCreate = () => {
    setForm(EMPTY_FORM);
    setShowModal(true);
  };

  const openEdit = (a: Announcement) => {
    setForm({
      id: a.id,
      title: a.title,
      content: a.content,
      category: a.category,
      is_pinned: Boolean(a.is_pinned),
      is_active: Boolean(a.is_active),
      expires_at: a.expires_at || '',
    });
    setShowModal(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.title.trim() || !form.content.trim()) return;
    setBusy(true);
    try {
      const url = form.id ? `/api/announcements/${form.id}` : '/api/announcements';
      const method = form.id ? 'PATCH' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        onToast(data.error || 'Gagal menyimpan pengumuman');
        return;
      }
      setShowModal(false);
      onToast(form.id ? 'Pengumuman diperbarui' : 'Pengumuman diterbitkan ke Aplikasi Karyawan');
      void load();
    } finally {
      setBusy(false);
    }
  };

  const handleQuickPatch = async (a: Announcement, patch: Partial<Announcement>) => {
    const res = await fetch(`/api/announcements/${a.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    if (res.ok) {
      void load();
    }
  };

  const handleDelete = async (a: Announcement) => {
    const res = await fetch(`/api/announcements/${a.id}`, { method: 'DELETE' });
    if (res.ok) {
      onToast(`Pengumuman "${a.title}" dihapus`);
      void load();
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-slate-200 bg-white p-5">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-blue-50 text-blue-600">
            <Megaphone className="h-5 w-5" />
          </span>
          <div>
            <h3 className="text-sm font-bold text-slate-900">Papan Pengumuman Perusahaan</h3>
            <p className="text-xs text-slate-500">
              Informasi yang aktif langsung muncul di beranda aplikasi HP semua karyawan.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <motion.button
            whileTap={{ scale: 0.96 }}
            type="button"
            onClick={() => void handleRefresh()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${spinning || loading ? 'animate-spin text-blue-600' : ''}`} />
            Refresh
          </motion.button>
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-bold text-white shadow-xs hover:bg-blue-700"
          >
            <Plus className="h-3.5 w-3.5" />
            Buat Pengumuman
          </button>
        </div>
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        {rows.map((a) => {
          const meta = CATEGORY_META[a.category] || CATEGORY_META.INFO;
          return (
            <div
              key={a.id}
              className={`flex flex-col justify-between rounded-3xl border bg-white p-5 transition ${
                a.is_active ? 'border-slate-200' : 'border-slate-200/70 opacity-65'
              }`}
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${meta.cls}`}>
                      {meta.label}
                    </span>
                    {a.is_pinned && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-slate-900 px-2 py-0.5 text-[10px] font-bold text-white">
                        <Pin className="h-2.5 w-2.5" />
                        Disematkan
                      </span>
                    )}
                    {!a.is_active && (
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-500">
                        Nonaktif
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openEdit(a)}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                      title="Edit"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete(a)}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                      title="Hapus"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                <h4 className="mt-2.5 text-sm font-bold text-slate-900">{a.title}</h4>
                <p className="mt-1 whitespace-pre-line text-xs leading-relaxed text-slate-600">{a.content}</p>
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-[11px] text-slate-400">
                <span>
                  {a.created_by || 'HR'} {a.expires_at ? `• Berlaku s/d ${a.expires_at}` : '• Tanpa batas waktu'}
                </span>
                <div className="flex items-center gap-3">
                  <CustomCheckbox
                    size="sm"
                    checked={Boolean(a.is_pinned)}
                    onChange={(next) => void handleQuickPatch(a, { is_pinned: next })}
                    label="Pin"
                  />
                  <CustomCheckbox
                    size="sm"
                    checked={Boolean(a.is_active)}
                    onChange={(next) => void handleQuickPatch(a, { is_active: next })}
                    label="Tampilkan"
                  />
                </div>
              </div>
            </div>
          );
        })}

        {rows.length === 0 && !loading && (
          <div className="rounded-3xl border border-dashed border-slate-200 bg-white p-10 text-center text-xs text-slate-400 md:col-span-2">
            Belum ada pengumuman internal. Klik &quot;Buat Pengumuman&quot; untuk mengirim info ke layar utama karyawan.
          </div>
        )}
      </div>

      <AnimatePresence>
        {showModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/45 p-4 backdrop-blur-xs"
          >
            <motion.form
              onSubmit={handleSubmit}
              initial={{ scale: 0.96, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.96, opacity: 0 }}
              className="w-full max-w-md space-y-3 rounded-3xl border border-slate-200 bg-white p-6 text-xs shadow-2xl"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold text-slate-900">
                  {form.id ? 'Edit Pengumuman' : 'Buat Pengumuman Baru'}
                </h3>
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div>
                <label className="text-[11px] font-semibold text-slate-600">Judul Pengumuman</label>
                <input
                  required
                  placeholder="Contoh: Info Tutup Buku Absensi Desember"
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-slate-900 outline-none focus:border-blue-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="text-[11px] font-semibold text-slate-600">Kategori</label>
                  <CustomSelect
                    value={form.category}
                    onChange={(val) => setForm({ ...form, category: val as AnnouncementCategory })}
                    className="mt-1 w-full"
                    options={[
                      { value: 'INFO', label: 'Info Umum' },
                      { value: 'PENTING', label: 'Penting' },
                      { value: 'LIBUR', label: 'Hari Libur' },
                      { value: 'PAYROLL', label: 'Gaji & Slip' },
                    ]}
                  />
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-slate-600">Tampilkan Sampai (Opsional)</label>
                  <CustomDatePicker
                    value={form.expires_at}
                    onChange={(val) => setForm({ ...form, expires_at: val })}
                    allowClear
                    placeholder="Tanpa batas"
                    className="mt-1 w-full"
                  />
                </div>
              </div>

              <div>
                <label className="text-[11px] font-semibold text-slate-600">Isi Pengumuman</label>
                <textarea
                  required
                  rows={4}
                  placeholder="Tulis informasi singkat dan jelas untuk seluruh karyawan..."
                  value={form.content}
                  onChange={(e) => setForm({ ...form, content: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-slate-900 outline-none focus:border-blue-500"
                />
              </div>

              <div className="flex items-center gap-4 pt-1">
                <CustomCheckbox
                  size="sm"
                  checked={form.is_pinned}
                  onChange={(next) => setForm({ ...form, is_pinned: next })}
                  label="Sematkan di paling atas"
                />
                <CustomCheckbox
                  size="sm"
                  checked={form.is_active}
                  onChange={(next) => setForm({ ...form, is_active: next })}
                  label="Aktif tampilkan"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2 font-semibold text-slate-600"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-xl bg-blue-600 px-4 py-2 font-bold text-white hover:bg-blue-700 disabled:opacity-60"
                >
                  {busy ? 'Menyimpan...' : 'Simpan & Publikasikan'}
                </button>
              </div>
            </motion.form>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
