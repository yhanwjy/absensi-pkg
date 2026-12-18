import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Loader2, ScanFace, ShieldAlert, X } from 'lucide-react';
import {
  type Employee,
  detectAndExtractFace,
  loadFaceModels,
  setAuthToken,
} from '@absensi/shared';

interface FaceLoginModalProps {
  requirePortalRole?: boolean;
  onSuccess: (employee: Employee) => void;
  onClose: () => void;
}

export function FaceLoginModal({
  requirePortalRole = false,
  onSuccess,
  onClose,
}: FaceLoginModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const onSuccessRef = useRef(onSuccess);
  onSuccessRef.current = onSuccess;
  const [status, setStatus] = useState('Menyiapkan kamera...');
  const [error, setError] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let lastAttempt = 0;

    async function start() {
      try {
        const [stream] = await Promise.all([
          navigator.mediaDevices.getUserMedia({
            video: { facingMode: 'user', width: { ideal: 480 }, height: { ideal: 360 } },
          }),
          loadFaceModels(),
        ]);
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
        setStatus('Hadapkan wajah ke kamera');

        const scanLoop = async () => {
          if (cancelled) return;
          const v = videoRef.current;
          if (v && v.readyState >= 2 && Date.now() - lastAttempt > 1400) {
            try {
              const det = await detectAndExtractFace(v);
              if (det && !cancelled) {
                lastAttempt = Date.now();
                setVerifying(true);
                setStatus('Memverifikasi...');
                const res = await fetch('/api/auth/login-face', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    descriptor: det.descriptor,
                    requirePortalRole,
                  }),
                });
                const data = await res.json();
                if (!cancelled) {
                  if (res.ok && data.employee) {
                    if (data.token) setAuthToken(data.token);
                    localStorage.setItem('pkg_mobile_user', JSON.stringify(data.employee));
                    onSuccessRef.current(data.employee as Employee);
                    return;
                  }
                  setVerifying(false);
                  setError(data.error || 'Wajah belum dikenali');
                  setStatus('Coba posisikan ulang wajah');
                }
              }
            } catch {
              setVerifying(false);
            }
          }
          if (!cancelled) timer = setTimeout(scanLoop, 280);
        };
        timer = setTimeout(scanLoop, 300);
      } catch {
        if (!cancelled) {
          setError('Kamera tidak tersedia / belum diizinkan.');
        }
      }
    }

    void start();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
    };
  }, [requirePortalRole]);

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
    >
      <motion.div
        initial={{ scale: 0.94, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        exit={{ scale: 0.94, opacity: 0 }}
        className="w-full max-w-sm overflow-hidden rounded-3xl border border-slate-200 bg-white p-5 shadow-2xl"
      >
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
              <ScanFace className="h-4 w-4" />
            </span>
            <h3 className="text-sm font-bold text-slate-900">Verifikasi Wajah</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="relative aspect-[4/3] overflow-hidden rounded-2xl bg-slate-950">
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className="h-full w-full -scale-x-100 object-cover"
          />
          <motion.div
            animate={{ y: ['10%', '82%', '10%'] }}
            transition={{ duration: 2.6, repeat: Infinity, ease: 'easeInOut' }}
            className="pointer-events-none absolute inset-x-8 h-0.5 bg-gradient-to-r from-transparent via-blue-400 to-transparent shadow-[0_0_12px_#3b82f6]"
          />
          <div className="absolute inset-x-3 bottom-3 flex items-center justify-center gap-1.5 rounded-xl bg-slate-950/75 px-3 py-2 text-[11px] font-semibold text-white backdrop-blur-md">
            {verifying && <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-400" />}
            <span>{status}</span>
          </div>
        </div>

        {error && (
          <div className="mt-3 flex items-center gap-1.5 rounded-xl bg-rose-50 px-3 py-2 text-[11px] font-semibold text-rose-700">
            <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}
      </motion.div>
    </motion.div>
  );
}
