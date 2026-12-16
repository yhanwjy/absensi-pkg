import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Camera, CheckCircle2, Loader2, ScanFace, Upload, X } from 'lucide-react';
import {
  type Employee,
  captureSquareThumbnail,
  detectAndExtractFace,
  loadFaceModels,
} from '@absensi/shared';

interface FaceEnrollModalProps {
  employee: Employee;
  onClose: () => void;
  onSaved: () => void;
}

export function FaceEnrollModal({ employee, onClose, onSaved }: FaceEnrollModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [modelsReady, setModelsReady] = useState(false);
  const [camReady, setCamReady] = useState(false);
  const [camErr, setCamErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState('Memuat model biometrik wajah...');

  useEffect(() => {
    let stream: MediaStream | null = null;
    let cancelled = false;

    async function init() {
      try {
        await loadFaceModels();
        if (!cancelled) {
          setModelsReady(true);
          setStatusMsg('Arahkan wajah ke bingkai atau unggah foto');
        }
      } catch {
        if (!cancelled) setStatusMsg('Gagal memuat model pengenalan wajah (periksa koneksi)');
      }

      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
          setCamReady(true);
        }
      } catch {
        if (!cancelled) setCamErr('Kamera tidak tersedia — gunakan unggah foto wajah di bawah.');
      }
    }

    void init();
    return () => {
      cancelled = true;
      if (stream) stream.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const saveDescriptor = async (descriptor: number[], photo: string | null) => {
    const res = await fetch(`/api/employees/${employee.id}/face`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ descriptor, photo }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Gagal menyimpan data biometrik');
    onSaved();
  };

  const handleCaptureFromCam = async () => {
    if (!videoRef.current || !modelsReady) return;
    setBusy(true);
    setStatusMsg('Mengekstrak 128 titik fitur wajah...');
    try {
      const res = await detectAndExtractFace(videoRef.current);
      if (!res) {
        setStatusMsg('Wajah tidak terdeteksi jelas. Pastikan pencahayaan cukup.');
        return;
      }
      const thumb = captureSquareThumbnail(videoRef.current, 200);
      await saveDescriptor(res.descriptor, thumb);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Gagal memproses wajah');
    } finally {
      setBusy(false);
    }
  };

  const handleUploadPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    setStatusMsg('Menganalisis foto wajah...');
    try {
      await loadFaceModels();
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.src = url;
      await new Promise((resolve, reject) => {
        img.onload = resolve;
        img.onerror = reject;
      });
      const res = await detectAndExtractFace(img);
      if (!res) {
        setStatusMsg('Tidak ada wajah terdeteksi di foto tersebut. Gunakan foto tampak depan.');
        URL.revokeObjectURL(url);
        return;
      }
      const thumb = captureSquareThumbnail(img, 200);
      URL.revokeObjectURL(url);
      await saveDescriptor(res.descriptor, thumb);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Gagal membaca foto');
    } finally {
      setBusy(false);
    }
  };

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
        className="w-full max-w-md rounded-3xl border border-[#E6E1D6] bg-white p-6 shadow-2xl"
      >
        <div className="flex items-start justify-between">
          <div>
            <h3 className="text-base font-bold text-[#1C1917]">Registrasi Wajah Biometrik</h3>
            <p className="text-xs text-[#78716C]">
              {employee.name} ({employee.nik})
            </p>
          </div>
          <button
            onClick={onClose}
            className="rounded-xl p-1.5 text-[#78716C] hover:bg-[#F5F3EE] hover:text-[#1C1917]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="relative mt-4 flex aspect-[4/3] items-center justify-center overflow-hidden rounded-2xl border border-[#E6E1D6] bg-[#1F1629]">
          <video
            ref={videoRef}
            playsInline
            muted
            className={`h-full w-full -scale-x-100 object-cover ${camReady ? 'block' : 'hidden'}`}
          />
          {camReady ? (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div className="h-44 w-36 rounded-[44%] border-2 border-dashed border-[#E26D2A]" />
            </div>
          ) : (
            <div className="p-6 text-center text-white/80">
              <ScanFace className="mx-auto h-10 w-10 text-[#E26D2A]" />
              <p className="mt-2 text-xs">{camErr || 'Menyiapkan kamera...'}</p>
            </div>
          )}
        </div>

        <div className="mt-3 flex items-center gap-2 rounded-xl bg-[#F5F3EE] px-3 py-2 text-xs text-[#57534E]">
          {!modelsReady || busy ? (
            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[#E26D2A]" />
          ) : (
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-700" />
          )}
          <span>{statusMsg}</span>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2.5">
          <button
            type="button"
            disabled={!camReady || !modelsReady || busy}
            onClick={() => void handleCaptureFromCam()}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#1F1629] py-2.5 text-xs font-semibold text-white transition hover:bg-[#312340] disabled:opacity-40"
          >
            <Camera className="h-4 w-4" />
            Rekam dari Kamera
          </button>

          <label className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-[#E6E1D6] bg-white py-2.5 text-xs font-semibold text-[#1C1917] transition hover:bg-[#F5F3EE]">
            <Upload className="h-4 w-4 text-[#E26D2A]" />
            Unggah Foto Wajah
            <input
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => void handleUploadPhoto(e)}
            />
          </label>
        </div>
      </motion.div>
    </motion.div>
  );
}
