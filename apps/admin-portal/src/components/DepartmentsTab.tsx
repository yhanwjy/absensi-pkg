import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Building2, Edit3, Plus, Trash2, Users } from 'lucide-react';
import { type Department, type Employee } from '@absensi/shared';
import { CustomSelect } from './CustomControls';

interface DepartmentsTabProps {
  departments: Department[];
  employees: Employee[];
  onRefresh: () => void;
  onToast: (msg: string) => void;
}

export function DepartmentsTab({ departments, employees, onRefresh, onToast }: DepartmentsTabProps) {
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<Department | null>(null);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({
    name: '',
    code: '',
    description: '',
    head_employee_id: '',
  });

  const openCreate = () => {
    setEditing(null);
    setForm({ name: '', code: '', description: '', head_employee_id: '' });
    setShowModal(true);
  };

  const openEdit = (d: Department) => {
    setEditing(d);
    setForm({
      name: d.name,
      code: d.code || '',
      description: d.description || '',
      head_employee_id: d.head_employee_id ? String(d.head_employee_id) : '',
    });
    setShowModal(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) return;
    setBusy(true);
    try {
      const payload = {
        name: form.name.trim(),
        code: form.code.trim(),
        description: form.description.trim(),
        head_employee_id: form.head_employee_id ? Number(form.head_employee_id) : null,
      };
      const res = await fetch(editing ? `/api/departments/${editing.id}` : '/api/departments', {
        method: editing ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        onToast(data.error || 'Gagal menyimpan departemen');
        return;
      }
      setShowModal(false);
      onToast(editing ? 'Departemen diperbarui' : 'Departemen baru ditambahkan');
      onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (d: Department) => {
    const res = await fetch(`/api/departments/${d.id}`, { method: 'DELETE' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      onToast(data.error || 'Gagal menghapus departemen');
      return;
    }
    onToast(`Departemen ${d.name} dihapus`);
    onRefresh();
  };

  const activeEmployees = employees.filter((e) => e.status === 'active');

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-slate-200 bg-white p-5">
        <div className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-2xl bg-blue-50 text-blue-600">
            <Building2 className="h-4 w-4" />
          </span>
          <div>
            <h3 className="text-sm font-bold text-slate-900">Data Master Departemen</h3>
            <p className="text-xs text-slate-500">
              Kelola departemen dan tetapkan pimpinan/kepala departemen default.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-blue-700"
        >
          <Plus className="h-3.5 w-3.5" />
          Tambah Departemen
        </button>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        {departments.map((d) => (
          <motion.div
            key={d.id}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            className="flex flex-col justify-between rounded-3xl border border-slate-200 bg-white p-5 shadow-xs"
          >
            <div>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="font-mono-num rounded-lg bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                    {d.code || 'DEPT'}
                  </span>
                  <h4 className="mt-1.5 text-sm font-bold text-slate-900">{d.name}</h4>
                </div>
                <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2.5 py-1 text-[11px] font-bold text-blue-700">
                  <Users className="h-3 w-3" />
                  {d.employee_count ?? 0}
                </span>
              </div>
              {d.description && (
                <p className="mt-1.5 text-xs text-slate-500">{d.description}</p>
              )}
              <div className="mt-3 rounded-2xl bg-slate-50 px-3 py-2 text-[11px]">
                <span className="text-slate-400">Pimpinan Dept: </span>
                <span className="font-bold text-slate-800">
                  {d.head_name ? `${d.head_name} (${d.head_nik})` : 'Belum ditentukan'}
                </span>
              </div>
            </div>

            <div className="mt-4 flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
              <button
                type="button"
                onClick={() => openEdit(d)}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Edit3 className="h-3 w-3" />
                Edit
              </button>
              <button
                type="button"
                onClick={() => void handleDelete(d)}
                className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-[11px] font-semibold text-rose-700 hover:bg-rose-100"
              >
                <Trash2 className="h-3 w-3" />
                Hapus
              </button>
            </div>
          </motion.div>
        ))}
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
              <h3 className="text-base font-bold text-slate-900">
                {editing ? 'Edit Departemen' : 'Tambah Departemen Baru'}
              </h3>
              <div className="grid grid-cols-3 gap-2">
                <div className="col-span-2">
                  <label className="text-[11px] font-semibold text-slate-600">Nama Departemen</label>
                  <input
                    required
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    placeholder="Contoh: Produksi, Gudang, HR..."
                    className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-slate-900"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-slate-600">Kode</label>
                  <input
                    value={form.code}
                    onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })}
                    placeholder="PROD"
                    className="font-mono-num mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-slate-900"
                  />
                </div>
              </div>
              <div>
                <label className="text-[11px] font-semibold text-slate-600">
                  Pimpinan / Kepala Departemen (Opsional)
                </label>
                <CustomSelect
                  value={form.head_employee_id}
                  onChange={(val) => setForm({ ...form, head_employee_id: val })}
                  className="mt-1 w-full"
                  placeholder="Pilih pimpinan departemen..."
                  options={[
                    { value: '', label: '— Belum Ditentukan —' },
                    ...activeEmployees.map((emp) => ({
                      value: String(emp.id),
                      label: `${emp.name} (${emp.nik} • ${emp.role})`,
                    })),
                  ]}
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-slate-600">Keterangan (Opsional)</label>
                <textarea
                  rows={2}
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  placeholder="Tugas/cakupan departemen..."
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-slate-900"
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
                  className="rounded-xl bg-blue-600 px-4 py-2 font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
                >
                  {busy ? 'Menyimpan...' : 'Simpan'}
                </button>
              </div>
            </motion.form>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
