import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { AlertTriangle, CheckCircle2, Loader2, ScanFace, ShieldCheck, X } from 'lucide-react';
import {
  type AttendanceRecord,
  detectAndExtractFace,
  loadFaceModels,
  matchFaceDescriptor,
} from '@absensi/shared';

interface FaceCheckResponse {
  record: AttendanceRecord & { registered_face_photo?: string | null };
  registeredDescriptor: number[] | null;
}

interface FaceCheckModalProps {
  attendanceId: number;
  onClose: () => void;
}

export function FaceCheckModal({ attendanceId, onClose }: FaceCheckModalProps) {
  const [data, setData] = useState<FaceCheckResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [auditing, setAuditing] = useState(false);
  const [auditResult, setAuditResult] = useState<{
    inScore?: string;
    outScore?: string;
    summary: string;
    matched: boolean;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/attendance/${attendanceId}/face-check`)
      .then((r) => r.json())
      .then((d: FaceCheckResponse) => {
        if (!cancelled) setData(d);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [attendanceId]);

  const verifyImageAgainstDescriptor = async (
    imgSrc: string,
    descriptor: number[],
    empMeta: { id: number; nik: string; name: string; department: string; role: string; avatar_color: string }
  ) => {
    const img = new Image();
    img.src = imgSrc;
    await new Promise((res, rej) => {
      img.onload = res;
      img.onerror = rej;
    });
    const det = await detectAndExtractFace(img);
    if (!det) return { ok: false, text: 'Wajah tidak terbaca di foto' };
    const m = matchFaceDescriptor(det.descriptor, [
      { ...empMeta, gender: 'L', is_terminal_admin: false, face_descriptor: descriptor, face_photo: null },
    ]);
    if (!m) return { ok: false, text: 'Tidak cocok (<60%)' };
    return { ok: true, text: `Sesuai (${m.confidencePct}%)` };
  };

  const runLiveAudit = async () => {
    if (!data || !data.registeredDescriptor) return;
    setAuditing(true);
    try {
      await loadFaceModels();
      const rec = data.record;
      const meta = {
        id: rec.employee_id,
        nik: rec.nik || '',
        name: rec.name || '',
        department: rec.department || '',
        role: rec.role || '',
        avatar_color: rec.avatar_color || '#1F1629',
      };

      let inRes: { ok: boolean; text: string } | null = null;
      let outRes: { ok: boolean; text: string } | null = null;

      if (rec.selfie_in) {
        inRes = await verifyImageAgainstDescriptor(rec.selfie_in, data.registeredDescriptor, meta);
      }
      if (rec.selfie_out) {
        outRes = await verifyImageAgainstDescriptor(rec.selfie_out, data.registeredDescriptor, meta);
      }

      const allOk =
        (inRes ? inRes.ok : true) && (outRes ? outRes.ok : true) && Boolean(inRes || outRes);

      setAuditResult({
        inScore: inRes?.text,
        outScore: outRes?.text,
        matched: allOk,
        summary: allOk
          ? 'Hasil verifikasi biometrik menyatakan wajah pada bukti absen SESUAI dengan profil karyawan.'
          : 'Peringatan: foto absen tidak cocok atau tidak memiliki wajah yang valid.',
      });
    } finally {
      setAuditing(false);
    }
  };

  const rec = data?.record;

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#1F1629]/50 p-4 backdrop-blur-xs"
    >
      <motion.div
        initial={{ scale: 0.96, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        exit={{ scale: 0.96, opacity: 0 }}
        className="w-full max-w-2xl rounded-3xl border border-[#E6E1D6] bg-white p-6 shadow-2xl"
      >
        <div className="flex items-start justify-between">
          <div>
            <h3 className="text-base font-bold text-[#1F1629]">
              Cek Kesesuaian Data Absen & Wajah
            </h3>
            {rec && (
              <p className="text-xs text-[#78716C]">
                {rec.name} ({rec.nik}) • {rec.date} • {rec.department}
              </p>
            )}
          </div>
          <button
            onClick={onClose}
            className="rounded-xl p-1.5 text-[#78716C] hover:bg-[#F5F3EE]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {loading || !rec ? (
          <div className="flex items-center justify-center py-16 text-xs text-[#78716C]">
            <Loader2 className="mr-2 h-4 w-4 animate-spin text-[#E26D2A]" />
            Memuat data biometrik...
          </div>
        ) : (
          <div className="mt-5 space-y-5">
            {/* Side-by-side Face Comparison */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="rounded-2xl border border-[#E6E1D6] bg-[#FAF9F6] p-3 text-center">
                <div className="mb-2 text-[11px] font-bold text-[#1F1629]">
                  Wajah Terdaftar (Profil)
                </div>
                {rec.registered_face_photo ? (
                  <img
                    src={rec.registered_face_photo}
                    alt="Terdaftar"
                    className="mx-auto aspect-square w-32 rounded-2xl object-cover ring-2 ring-[#1F1629]"
                  />
                ) : (
                  <div className="mx-auto flex aspect-square w-32 items-center justify-center rounded-2xl bg-[#EDE9E0] text-xs text-[#78716C]">
                    Belum Daftar
                  </div>
                )}
                <div className="mt-2 text-[10px] text-[#78716C]">Referensi Biometrik</div>
              </div>

              <div className="rounded-2xl border border-[#E6E1D6] bg-[#FAF9F6] p-3 text-center">
                <div className="mb-2 text-[11px] font-bold text-[#1F1629]">
                  Bukti Scan Masuk
                </div>
                {rec.selfie_in ? (
                  <img
                    src={rec.selfie_in}
                    alt="Masuk"
                    className="mx-auto aspect-square w-32 rounded-2xl object-cover ring-1 ring-[#E6E1D6]"
                  />
                ) : (
                  <div className="mx-auto flex aspect-square w-32 items-center justify-center rounded-2xl bg-[#EDE9E0] text-xs text-[#78716C]">
                    Tidak Ada Foto
                  </div>
                )}
                <div className="font-mono-num mt-2 text-[11px] font-bold text-[#1C1917]">
                  {rec.clock_in || '-'}
                </div>
                {auditResult?.inScore && (
                  <div className="mt-0.5 text-[10px] font-bold text-emerald-700">
                    {auditResult.inScore}
                  </div>
                )}
              </div>

              <div className="rounded-2xl border border-[#E6E1D6] bg-[#FAF9F6] p-3 text-center">
                <div className="mb-2 text-[11px] font-bold text-[#1F1629]">
                  Bukti Scan Pulang
                </div>
                {rec.selfie_out ? (
                  <img
                    src={rec.selfie_out}
                    alt="Pulang"
                    className="mx-auto aspect-square w-32 rounded-2xl object-cover ring-1 ring-[#E6E1D6]"
                  />
                ) : (
                  <div className="mx-auto flex aspect-square w-32 items-center justify-center rounded-2xl bg-[#EDE9E0] text-xs text-[#78716C]">
                    Tidak Ada Foto
                  </div>
                )}
                <div className="font-mono-num mt-2 text-[11px] font-bold text-[#1C1917]">
                  {rec.clock_out || '-'}
                </div>
                {auditResult?.outScore && (
                  <div className="mt-0.5 text-[10px] font-bold text-emerald-700">
                    {auditResult.outScore}
                  </div>
                )}
              </div>
            </div>

            {/* Recorded Match Confidence & Live Verification */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E6E1D6] bg-[#F5F3EE] p-4">
              <div className="flex items-center gap-2.5 text-xs">
                <ShieldCheck className="h-5 w-5 text-[#E26D2A]" />
                <div>
                  <div className="font-bold text-[#1F1629]">
                    Skor Terminal Tercatat:{' '}
                    <span className="font-mono-num text-emerald-700">
                      {rec.face_confidence ? `${rec.face_confidence}% Cocok` : 'Tidak tercatat'}
                    </span>
                  </div>
                  <div className="text-[11px] text-[#78716C]">
                    Metode: {rec.method_in || '-'} • Status: {rec.status}
                  </div>
                </div>
              </div>

              <button
                disabled={auditing || !data.registeredDescriptor || (!rec.selfie_in && !rec.selfie_out)}
                onClick={() => void runLiveAudit()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#1F1629] px-4 py-2 text-xs font-bold text-white transition hover:bg-[#312340] disabled:opacity-40"
              >
                {auditing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#E26D2A]" />
                ) : (
                  <ScanFace className="h-3.5 w-3.5 text-[#E26D2A]" />
                )}
                Uji Kecocokan Wajah Sekarang
              </button>
            </div>

            {auditResult && (
              <div
                className={`flex items-center gap-2.5 rounded-2xl border p-3.5 text-xs font-semibold ${
                  auditResult.matched
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                    : 'border-rose-200 bg-rose-50 text-rose-900'
                }`}
              >
                {auditResult.matched ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
                ) : (
                  <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600" />
                )}
                {auditResult.summary}
              </div>
            )}
          </div>
        )}
      </motion.div>
    </motion.div>
  );
}
