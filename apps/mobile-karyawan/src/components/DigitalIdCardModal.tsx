import { motion } from 'framer-motion';
import { BadgeCheck, ShieldCheck, X } from 'lucide-react';
import { type Employee, getInitials } from '@absensi/shared';

function buildDeterministicQrMatrix(seed: string, size = 15): boolean[][] {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const grid: boolean[][] = Array.from({ length: size }, () => Array(size).fill(false));
  const isFinder = (r: number, c: number) =>
    (r < 5 && c < 5) || (r < 5 && c >= size - 5) || (r >= size - 5 && c < 5);

  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (isFinder(r, c)) {
        const lr = r >= size - 5 ? r - (size - 5) : r;
        const lc = c >= size - 5 ? c - (size - 5) : c;
        grid[r][c] = lr === 0 || lr === 4 || lc === 0 || lc === 4 || (lr === 2 && lc === 2);
      } else {
        h ^= (r * 31 + c * 17) & 0xff;
        h = Math.imul(h, 16777619);
        grid[r][c] = ((h >>> 16) & 1) === 1;
      }
    }
  }
  return grid;
}

export function DigitalIdCardModal({
  employee,
  companyName = 'PKG',
  onClose,
}: {
  employee: Employee;
  companyName?: string;
  onClose: () => void;
}) {
  const qrPayload = `PKG-ID:${employee.nik}:${employee.id}`;
  const matrix = buildDeterministicQrMatrix(qrPayload, 15);

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      onClick={onClose}
      className="absolute inset-0 z-50 flex items-center justify-center bg-[#0F172A]/70 p-4 backdrop-blur-xs"
    >
      <motion.div
        initial={{ scale: 0.92, y: 16 }}
        animate={{ scale: 1, y: 0 }}
        exit={{ scale: 0.92, y: 16 }}
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-[310px] overflow-hidden rounded-[26px] bg-gradient-to-b from-[#0F172A] via-[#1E293B] to-[#0F172A] text-white shadow-2xl ring-1 ring-white/15"
      >
        <button
          type="button"
          onClick={onClose}
          className="absolute right-3.5 top-3.5 z-10 rounded-full bg-white/10 p-1.5 text-white/80 hover:bg-white/20"
        >
          <X className="h-4 w-4" />
        </button>

        {/* Top Lanyard Header */}
        <div className="relative px-6 pb-5 pt-6 text-center">
          <div className="mx-auto mb-4 h-1.5 w-12 rounded-full bg-white/20" />
          <div className="inline-flex items-center gap-1.5 rounded-full bg-blue-500/20 px-3 py-1 text-[10px] font-extrabold uppercase tracking-[0.2em] text-blue-300 ring-1 ring-blue-400/30">
            <ShieldCheck className="h-3 w-3" />
            ID CARD DIGITAL • {companyName}
          </div>

          <div className="mt-5 flex justify-center">
            {employee.face_photo ? (
              <img
                src={employee.face_photo}
                alt={employee.name}
                className="h-24 w-24 rounded-3xl object-cover shadow-lg ring-4 ring-blue-500/40"
              />
            ) : (
              <div
                className="flex h-24 w-24 items-center justify-center rounded-3xl text-2xl font-extrabold text-white shadow-lg ring-4 ring-blue-500/40"
                style={{ backgroundColor: employee.avatar_color || '#2563EB' }}
              >
                {getInitials(employee.name)}
              </div>
            )}
          </div>

          <h3 className="mt-4 text-lg font-extrabold tracking-tight text-white">{employee.name}</h3>
          <p className="text-xs font-medium text-blue-200">{employee.role}</p>
          <p className="mt-0.5 text-[11px] text-white/60">{employee.department}</p>

          <div className="mt-3 inline-flex items-center gap-1.5 rounded-xl bg-white/10 px-3 py-1 font-mono text-xs font-bold tracking-wider text-white">
            <BadgeCheck className="h-3.5 w-3.5 text-emerald-400" />
            {employee.nik}
          </div>
        </div>

        {/* Bottom White QR Section */}
        <div className="rounded-t-3xl bg-white px-6 py-5 text-center text-[#0F172A]">
          <div className="mx-auto inline-block rounded-2xl border border-slate-200 bg-white p-2.5 shadow-xs">
            <svg viewBox="0 0 15 15" className="h-28 w-28" shapeRendering="crispEdges">
              <rect width="15" height="15" fill="#ffffff" />
              {matrix.map((row, r) =>
                row.map((cell, c) =>
                  cell ? <rect key={`${r}-${c}`} x={c} y={r} width={1} height={1} fill="#0F172A" /> : null
                )
              )}
            </svg>
          </div>
          <div className="mt-2.5 font-mono text-[11px] font-bold tracking-widest text-slate-700">
            {employee.nik}
          </div>
          <div className="mt-1 flex items-center justify-center gap-2 text-[10px] font-semibold text-slate-500">
            <span className="inline-block h-1.5 w-1.5 rounded-full bg-emerald-500" />
            Karyawan Aktif • {employee.shift_name || 'Shift Reguler'}
          </div>
        </div>
      </motion.div>
    </motion.div>
  );
}
