import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  KeyRound,
  Loader2,
  Play,
  Sparkles,
  Trash2,
  Volume2,
  AlertTriangle,
} from 'lucide-react';
import { playVoiceClipUrls } from '../utils/gestureAndVoice';

interface MaskedKeyInfo {
  index: number;
  masked: string;
}

interface KeyStateInfo {
  index: number;
  masked: string;
  status: 'ready' | 'healthy' | 'cooldown' | 'dead' | 'error';
  successCount: number;
  failCount: number;
  lastError: string;
}

interface VoiceStatusResponse {
  engineMode: 'gemini_sunda' | 'browser_tts';
  characterMode: 'cross' | 'kabayan' | 'iteung';
  keyCount: number;
  maskedKeys: MaskedKeyInfo[];
  totalWavFiles: number;
  employeeReady: number;
  employeeTotal: number;
  phraseReady: number;
  phraseTotal: number;
  syllableTotalPerChar: number;
  syllableReadyKabayan: number;
  syllableReadyIteung: number;
  job: {
    running: boolean;
    pack: string | null;
    total: number;
    done: number;
    generated: number;
    skipped: number;
    failed: number;
    currentLabel: string;
    lastError: string;
    keyStates: KeyStateInfo[];
  };
}

interface VoiceSettingsCardProps {
  onToast: (msg: string) => void;
}

export function VoiceSettingsCard({ onToast }: VoiceSettingsCardProps) {
  const [status, setStatus] = useState<VoiceStatusResponse | null>(null);
  const [engineMode, setEngineMode] = useState<'gemini_sunda' | 'browser_tts'>('gemini_sunda');
  const [characterMode, setCharacterMode] = useState<'cross' | 'kabayan' | 'iteung'>('cross');
  const [keysInput, setKeysInput] = useState('');
  const [savingConfig, setSavingConfig] = useState(false);
  const [testingChar, setTestingChar] = useState<'kabayan' | 'iteung' | null>(null);
  const [startingPack, setStartingPack] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/voice/status');
      if (!res.ok) return;
      const data: VoiceStatusResponse = await res.json();
      setStatus(data);
      setEngineMode(data.engineMode || 'gemini_sunda');
      setCharacterMode(data.characterMode || 'cross');
    } catch {
      // ignore transient error
    }
  }, []);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  useEffect(() => {
    if (!status?.job?.running) return;
    const timer = setInterval(() => {
      void loadStatus();
    }, 1500);
    return () => clearInterval(timer);
  }, [status?.job?.running, loadStatus]);

  const handleSaveConfig = async (replaceKeys = false) => {
    setSavingConfig(true);
    setErrorMsg(null);
    try {
      const payload: Record<string, string> = {
        engineMode,
        characterMode,
      };
      if (keysInput.trim()) {
        if (replaceKeys || !status?.keyCount) {
          payload.apiKeys = keysInput.trim();
        } else {
          payload.appendKeys = keysInput.trim();
        }
      }
      const res = await fetch('/api/voice/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Gagal menyimpan konfigurasi suara');
        return;
      }
      setKeysInput('');
      onToast(`Pengaturan suara Sunda disimpan (${data.keyCount || 0} API Key aktif)`);
      await loadStatus();
    } catch {
      setErrorMsg('Gagal menghubungi server');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleTestVoice = async (charId: 'kabayan' | 'iteung') => {
    setTestingChar(charId);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/voice/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          charId,
          apiKeys: keysInput.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Gagal mengetes suara Gemini');
        return;
      }
      await playVoiceClipUrls([data.clipUrl], 'clip');
      onToast(`Memutar suara ${charId === 'kabayan' ? 'Si Kabayan' : 'Si Iteung'}`);
      await loadStatus();
    } catch {
      setErrorMsg('Gagal mengetes audio Gemini');
    } finally {
      setTestingChar(null);
    }
  };

  const handleGeneratePack = async (pack: 'core' | 'syllables' | 'all') => {
    setStartingPack(pack);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/voice/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pack,
          characterMode,
          apiKeys: keysInput.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Gagal memulai generate suara');
        return;
      }
      if (keysInput.trim()) setKeysInput('');
      onToast(`Proses generate ${data.total} file audio dimulai...`);
      await loadStatus();
    } catch {
      setErrorMsg('Koneksi ke server gagal');
    } finally {
      setStartingPack(null);
    }
  };

  const handleClearCache = async () => {
    try {
      const res = await fetch('/api/voice/cache', { method: 'DELETE' });
      const data = await res.json();
      if (res.ok) {
        onToast(`${data.removed || 0} file cache audio dihapus`);
        await loadStatus();
      }
    } catch {
      setErrorMsg('Gagal menghapus cache audio');
    }
  };

  const job = status?.job;
  const pct = job && job.total > 0 ? Math.min(100, Math.round((job.done / job.total) * 100)) : 0;

  return (
    <div className="border-t border-[#EFECE4] pt-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Volume2 className="h-4 w-4 text-[#E26D2A]" />
          <div>
            <h3 className="text-xs font-bold text-[#1F1629]">
              Suara Terminal Bahasa Sunda (Si Kabayan &amp; Si Iteung)
            </h3>
            <p className="text-[10px] text-[#78716C]">
              Generate audio via Gemini TTS (Multi-Key Failover) &amp; simpan permanen di server
            </p>
          </div>
        </div>
        <span className="font-mono-num rounded-full bg-[#FAF9F6] px-2.5 py-1 text-[10px] font-bold text-[#1F1629] ring-1 ring-[#E6E1D6]">
          {status?.totalWavFiles ?? 0} file .wav tersimpan
        </span>
      </div>

      {/* Mode & Karakter */}
      <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <div>
          <label className="text-[10px] font-bold uppercase tracking-wider text-[#78716C]">
            Engine Suara
          </label>
          <select
            value={engineMode}
            onChange={(e) => setEngineMode(e.target.value as 'gemini_sunda' | 'browser_tts')}
            className="mt-1 w-full rounded-xl border border-[#E6E1D6] bg-[#FAF9F6] px-3 py-2 text-xs font-semibold text-[#1C1917] outline-none focus:border-[#E26D2A]"
          >
            <option value="gemini_sunda">Bahasa Sunda (Cache Gemini .wav)</option>
            <option value="browser_tts">TTS Bawaan Browser (Sunda Teks)</option>
          </select>
        </div>

        <div>
          <label className="text-[10px] font-bold uppercase tracking-wider text-[#78716C]">
            Karakter Suara
          </label>
          <select
            value={characterMode}
            onChange={(e) =>
              setCharacterMode(e.target.value as 'cross' | 'kabayan' | 'iteung')
            }
            className="mt-1 w-full rounded-xl border border-[#E6E1D6] bg-[#FAF9F6] px-3 py-2 text-xs font-semibold text-[#1C1917] outline-none focus:border-[#E26D2A]"
          >
            <option value="cross">Silang (Iteung nyapa Kang, Kabayan nyapa Teh)</option>
            <option value="kabayan">Semua Si Kabayan (Pria Sunda)</option>
            <option value="iteung">Semua Si Iteung (Wanita Sunda)</option>
          </select>
        </div>
      </div>

      {/* Multi-API Keys Failover */}
      <div className="mt-3 rounded-2xl border border-[#EFECE4] bg-[#FAF9F6] p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#1F1629]">
            <KeyRound className="h-3.5 w-3.5 text-[#E26D2A]" />
            Gemini API Keys (Multi-Key Failover)
          </div>
          <span className="text-[10px] font-semibold text-[#78716C]">
            {status?.keyCount ? `${status.keyCount} key tersimpan` : 'Belum ada key'}
          </span>
        </div>

        {status && status.maskedKeys.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {status.maskedKeys.map((k) => (
              <span
                key={k.index}
                className="font-mono-num inline-flex items-center gap-1 rounded-lg bg-white px-2 py-0.5 text-[10px] font-semibold text-[#1F1629] ring-1 ring-[#E6E1D6]"
              >
                #{k.index}: {k.masked}
              </span>
            ))}
          </div>
        )}

        <textarea
          rows={2}
          value={keysInput}
          onChange={(e) => setKeysInput(e.target.value)}
          placeholder="Tempel 1 atau lebih Gemini API Key (pisahkan baris baru / koma). Jika Key #1 gagal atau kuota habis, otomatis lanjut ke Key #2, #3, ..."
          className="font-mono-num mt-2 w-full rounded-xl border border-[#E6E1D6] bg-white px-3 py-2 text-[11px] outline-none focus:border-[#E26D2A]"
        />

        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={savingConfig}
            onClick={() => void handleSaveConfig(false)}
            className="rounded-xl bg-[#1F1629] px-3 py-1.5 text-[11px] font-bold text-white hover:bg-[#312340] disabled:opacity-60"
          >
            {savingConfig ? 'Menyimpan...' : status?.keyCount && keysInput.trim() ? 'Tambah Key & Simpan' : 'Simpan Pengaturan'}
          </button>
          {status?.keyCount && keysInput.trim() ? (
            <button
              type="button"
              disabled={savingConfig}
              onClick={() => void handleSaveConfig(true)}
              className="rounded-xl border border-[#E6E1D6] bg-white px-2.5 py-1.5 text-[11px] font-bold text-[#57534E] hover:bg-[#EFECE4]"
            >
              Ganti Semua Key
            </button>
          ) : null}
          <button
            type="button"
            disabled={testingChar !== null}
            onClick={() => void handleTestVoice('kabayan')}
            className="inline-flex items-center gap-1 rounded-xl border border-[#E6E1D6] bg-white px-2.5 py-1.5 text-[11px] font-bold text-[#1F1629] hover:bg-[#EFECE4] disabled:opacity-60"
          >
            {testingChar === 'kabayan' ? <Loader2 className="h-3 w-3 animate-spin" /> : <Play className="h-3 w-3 text-[#E26D2A]" />}
            Test Kabayan
          </button>
          <button
            type="button"
            disabled={testingChar !== null}
            onClick={() => void handleTestVoice('iteung')}
            className="inline-flex items-center gap-1 rounded-xl border border-[#E6E1D6] bg-white px-2.5 py-1.5 text-[11px] font-bold text-[#1F1629] hover:bg-[#EFECE4] disabled:opacity-60"
          >
            {testingChar === 'iteung' ? <Loader2 className="h-3 w-3 animate-spin" /> : <Play className="h-3 w-3 text-[#E26D2A]" />}
            Test Iteung
          </button>
        </div>
      </div>

      {/* Cache & Batch Generator */}
      <div className="mt-3 rounded-2xl border border-[#EFECE4] bg-white p-3">
        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="rounded-xl bg-[#FAF9F6] p-2">
            <div className="font-mono-num text-sm font-extrabold text-[#1F1629]">
              {status?.employeeReady ?? 0}/{status?.employeeTotal ?? 0}
            </div>
            <div className="text-[10px] font-semibold text-[#78716C]">Sapaan Karyawan</div>
          </div>
          <div className="rounded-xl bg-[#FAF9F6] p-2">
            <div className="font-mono-num text-sm font-extrabold text-[#1F1629]">
              {status?.phraseReady ?? 0}/{status?.phraseTotal ?? 0}
            </div>
            <div className="text-[10px] font-semibold text-[#78716C]">Kalimat Sunda</div>
          </div>
          <div className="rounded-xl bg-[#FAF9F6] p-2">
            <div className="font-mono-num text-sm font-extrabold text-[#1F1629]">
              {Math.max(status?.syllableReadyKabayan ?? 0, status?.syllableReadyIteung ?? 0)}/
              {status?.syllableTotalPerChar ?? 0}
            </div>
            <div className="text-[10px] font-semibold text-[#78716C]">Bank a-i-u-e-o</div>
          </div>
        </div>

        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={Boolean(job?.running) || startingPack !== null}
            onClick={() => void handleGeneratePack('core')}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#E26D2A] px-3 py-1.5 text-[11px] font-bold text-white hover:bg-[#c95b1e] disabled:opacity-60"
          >
            <Sparkles className="h-3.5 w-3.5" />
            Generate Sapaan &amp; Kalimat
          </button>
          <button
            type="button"
            disabled={Boolean(job?.running) || startingPack !== null}
            onClick={() => void handleGeneratePack('syllables')}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#1F1629] px-3 py-1.5 text-[11px] font-bold text-white hover:bg-[#312340] disabled:opacity-60"
          >
            Generate Bank a-i-u-e-o &amp; Suku Kata
          </button>
          {status && status.totalWavFiles > 0 && !job?.running && (
            <button
              type="button"
              onClick={() => void handleClearCache()}
              className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] font-bold text-rose-700 hover:bg-rose-100"
            >
              <Trash2 className="h-3 w-3" />
              Reset Cache
            </button>
          )}
        </div>

        {job && (job.running || job.done > 0) && (
          <div className="mt-2.5 rounded-xl bg-[#FAF9F6] p-2.5 ring-1 ring-[#EFECE4]">
            <div className="flex items-center justify-between text-[11px] font-bold text-[#1F1629]">
              <span className="flex items-center gap-1.5">
                {job.running ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#E26D2A]" />
                ) : (
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                )}
                {job.running ? job.currentLabel || 'Memproses...' : 'Generate selesai'}
              </span>
              <span className="font-mono-num">
                {job.done}/{job.total} ({pct}%)
              </span>
            </div>
            <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-[#EFECE4]">
              <div
                className="h-full rounded-full bg-[#E26D2A] transition-all duration-300"
                style={{ width: `${pct}%` }}
              />
            </div>
            <div className="font-mono-num mt-1.5 flex flex-wrap gap-3 text-[10px] text-[#57534E]">
              <span>Baru: {job.generated}</span>
              <span>Dari cache: {job.skipped}</span>
              {job.failed > 0 && <span className="font-bold text-rose-600">Gagal: {job.failed}</span>}
            </div>
            {job.keyStates && job.keyStates.length > 0 && (
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {job.keyStates.map((ks) => (
                  <span
                    key={ks.index}
                    title={ks.lastError || ks.status}
                    className={`font-mono-num rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${
                      ks.status === 'healthy'
                        ? 'bg-emerald-50 text-emerald-700'
                        : ks.status === 'dead' || ks.status === 'cooldown'
                          ? 'bg-rose-50 text-rose-700'
                          : 'bg-white text-[#57534E] ring-1 ring-[#E6E1D6]'
                    }`}
                  >
                    Key #{ks.index} ({ks.status}) • {ks.successCount} ok
                  </span>
                ))}
              </div>
            )}
            {job.lastError && (
              <div className="mt-1.5 text-[10px] font-semibold text-rose-700">
                Info error terakhir: {job.lastError}
              </div>
            )}
          </div>
        )}

        {errorMsg && (
          <div className="mt-2 flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] font-semibold text-rose-800">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            {errorMsg}
          </div>
        )}
      </div>
    </div>
  );
}
