import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, ChevronDown, Search } from 'lucide-react';
import { type Employee, getInitials } from '@absensi/shared';

interface EmployeeSelectProps {
  employees: Employee[];
  value: number;
  onChange: (employeeId: number) => void;
  placeholder?: string;
}

export function EmployeeSelect({
  employees,
  value,
  onChange,
  placeholder = 'Pilih karyawan...',
}: EmployeeSelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onClickOutside);
    return () => document.removeEventListener('mousedown', onClickOutside);
  }, []);

  const selected = useMemo(
    () => employees.find((e) => e.id === value) || null,
    [employees, value]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return employees;
    return employees.filter(
      (e) =>
        e.name.toLowerCase().includes(q) ||
        e.nik.toLowerCase().includes(q) ||
        e.department.toLowerCase().includes(q)
    );
  }, [employees, query]);

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center justify-between gap-3 rounded-2xl border border-[#E6E1D6] bg-[#FAF9F6] px-3.5 py-2.5 text-left transition hover:border-[#1F1629]/40 focus:border-[#1F1629]"
      >
        {selected ? (
          <div className="flex min-w-0 items-center gap-2.5">
            {selected.face_photo ? (
              <img
                src={selected.face_photo}
                alt={selected.name}
                className="h-8 w-8 shrink-0 rounded-xl object-cover ring-1 ring-[#E6E1D6]"
              />
            ) : (
              <div
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-[11px] font-bold text-white"
                style={{ backgroundColor: selected.avatar_color }}
              >
                {getInitials(selected.name)}
              </div>
            )}
            <div className="min-w-0">
              <div className="truncate text-xs font-bold text-[#1C1917]">{selected.name}</div>
              <div className="font-mono-num text-[10px] text-[#78716C]">
                {selected.nik} • {selected.department}
              </div>
            </div>
          </div>
        ) : (
          <span className="text-xs text-[#78716C]">{placeholder}</span>
        )}

        <div className="flex shrink-0 items-center gap-2">
          {selected && (
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                selected.face_enrolled
                  ? 'bg-emerald-50 text-emerald-800'
                  : 'bg-[#EDE9E0] text-[#78716C]'
              }`}
            >
              {selected.face_enrolled ? 'Terdaftar' : 'Belum'}
            </span>
          )}
          <ChevronDown
            className={`h-4 w-4 text-[#78716C] transition-transform ${open ? 'rotate-180' : ''}`}
          />
        </div>
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 6 }}
            transition={{ duration: 0.14 }}
            className="absolute left-0 right-0 z-50 mt-2 overflow-hidden rounded-2xl border border-[#E6E1D6] bg-white shadow-xl"
          >
            <div className="border-b border-[#EFECE4] p-2.5">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#A8A29E]" />
                <input
                  autoFocus
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Cari nama, NIK, atau departemen..."
                  className="w-full rounded-xl bg-[#FAF9F6] py-2 pl-8 pr-3 text-xs text-[#1C1917] outline-none"
                />
              </div>
            </div>

            <div className="max-h-56 overflow-y-auto p-1.5">
              {filtered.map((emp) => {
                const isSel = emp.id === value;
                return (
                  <button
                    key={emp.id}
                    type="button"
                    onClick={() => {
                      onChange(emp.id);
                      setOpen(false);
                      setQuery('');
                    }}
                    className={`flex w-full items-center justify-between gap-2.5 rounded-xl px-3 py-2 text-left transition ${
                      isSel ? 'bg-[#F5F3EE]' : 'hover:bg-[#FAF9F6]'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      {emp.face_photo ? (
                        <img
                          src={emp.face_photo}
                          alt={emp.name}
                          className="h-7 w-7 shrink-0 rounded-lg object-cover"
                        />
                      ) : (
                        <div
                          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[10px] font-bold text-white"
                          style={{ backgroundColor: emp.avatar_color }}
                        >
                          {getInitials(emp.name)}
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="truncate text-xs font-bold text-[#1C1917]">{emp.name}</div>
                        <div className="font-mono-num text-[10px] text-[#78716C]">
                          {emp.nik} • {emp.department}
                        </div>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[9px] font-bold ${
                          emp.face_enrolled
                            ? 'bg-emerald-50 text-emerald-800'
                            : 'bg-[#EDE9E0] text-[#78716C]'
                        }`}
                      >
                        {emp.face_enrolled ? 'Wajah OK' : 'Belum'}
                      </span>
                      {isSel && <Check className="h-3.5 w-3.5 text-[#1F1629]" />}
                    </div>
                  </button>
                );
              })}
              {filtered.length === 0 && (
                <div className="py-6 text-center text-xs text-[#A8A29E]">
                  Karyawan tidak ditemukan
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
