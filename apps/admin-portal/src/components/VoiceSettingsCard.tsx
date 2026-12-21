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
import { CustomSelect } from './CustomControls';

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
  const [bankTestText, setBankTestText] = useState('Euis');
  const [bankTestChar, setBankTestChar] = useState<'iteung' | 'kabayan'>('iteung');
  const [bankBusy, setBankBusy] = useState(false);
  const [bankResult, setBankResult] = useState<{
    ok: boolean;
    source?: string;
    steps: string[];
    missingTokens: string[];
    error?: string;
  } | null>(null);
  const [showInv, setShowInv] = useState(false);
  const [invItems, setInvItems] = useState<
    Array<{ token: string; spoken: string; lenGroup: number; cached: boolean }>
  >([]);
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
    if (!showInv) return;
    fetch(`/api/voice/inventory?charId=${bankTestChar}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.items) setInvItems(d.items);
      })
      .catch(() => undefined);
  }, [showInv, bankTestChar, status?.totalWavFiles]);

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

  const handleTestVoice = async (charId: 'kabayan' | 'iteung', customText?: string) => {
    setTestingChar(charId);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/voice/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          charId,
          text: customText?.trim() || undefined,
          apiKeys: keysInput.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Gagal mengetes suara Gemini');
        return;
      }
      await playVoiceClipUrls([data.clipUrl], 'clip');
      onToast(
        `Memutar ${customText ? `"${customText}"` : 'suara'} (${charId === 'kabayan' ? 'Si Kabayan' : 'Si Iteung'})`
      );
      await loadStatus();
    } catch {
      setErrorMsg('Gagal mengetes audio Gemini');
    } finally {
      setTestingChar(null);
    }
  };

  const handlePlayFromBank = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!bankTestText.trim()) return;
    setBankBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/voice/test-bank', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: bankTestText.trim(), charId: bankTestChar }),
      });
      const data = await res.json();
      setBankResult({
        ok: Boolean(data.ok),
        source: data.source,
        steps: data.steps || [],
        missingTokens: data.missingTokens || [],
        error: data.error,
      });
      if (data.ok && Array.isArray(data.clipUrls) && data.clipUrls.length > 0) {
        await playVoiceClipUrls(data.clipUrls, data.mode === 'stitch' ? 'stitch' : 'clip');
        onToast(`Diputar dari Bank Data (${bankTestChar === 'kabayan' ? 'Si Kabayan' : 'Si Iteung'})`);
      }
    } catch {
      setErrorMsg('Gagal memutar audio dari Bank Data');
    } finally {
      setBankBusy(false);
    }
  };

  const handleGeneratePack = async (pack: 'employees' | 'phrases' | 'syllables') => {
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
    <div className="border-t border-[#E2E8F0] pt-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Volume2 className="h-4 w-4 text-[#2563EB]" />
          <div>
            <h3 className="text-xs font-bold text-[#0F172A]">
              Suara Terminal Bahasa Sunda (Si Kabayan &amp; Si Iteung)
            </h3>
            <p className="text-[10px] text-[#78716C]">
              Generate audio via Gemini TTS (Multi-Key Failover) &amp; simpan permanen di server
            </p>
          </div>
        </div>
        <span className="font-mono-num rounded-full bg-[#F8FAFC] px-2.5 py-1 text-[10px] font-bold text-[#0F172A] ring-1 ring-[#E2E8F0]">
          {status?.totalWavFiles ?? 0} file .wav tersimpan
        </span>
      </div>

      {/* Mode & Karakter */}
      <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <div>
          <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
            Engine Suara
          </label>
          <CustomSelect
            value={engineMode}
            onChange={(val) => setEngineMode(val as 'gemini_sunda' | 'browser_tts')}
            className="mt-1 w-full"
            options={[
              { value: 'gemini_sunda', label: 'Bahasa Sunda (Cache Gemini .wav)' },
              { value: 'browser_tts', label: 'TTS Bawaan Browser (Sunda Teks)' },
            ]}
          />
        </div>

        <div>
          <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
            Karakter Suara
          </label>
          <CustomSelect
            value={characterMode}
            onChange={(val) => setCharacterMode(val as 'cross' | 'kabayan' | 'iteung')}
            className="mt-1 w-full"
            options={[
              { value: 'cross', label: 'Silang (Iteung nyapa Kang, Kabayan nyapa Teh)' },
              { value: 'kabayan', label: 'Semua Si Kabayan (Pria Sunda)' },
              { value: 'iteung', label: 'Semua Si Iteung (Wanita Sunda)' },
            ]}
          />
        </div>
      </div>

      {/* Multi-API Keys Failover */}
      <div className="mt-3 rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#0F172A]">
            <KeyRound className="h-3.5 w-3.5 text-[#2563EB]" />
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
                className="font-mono-num inline-flex items-center gap-1 rounded-lg bg-white px-2 py-0.5 text-[10px] font-semibold text-[#0F172A] ring-1 ring-[#E2E8F0]"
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
          className="font-mono-num mt-2 w-full rounded-xl border border-[#E2E8F0] bg-white px-3 py-2 text-[11px] outline-none focus:border-[#2563EB]"
        />

        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={savingConfig}
            onClick={() => void handleSaveConfig(false)}
            className="rounded-xl bg-[#0F172A] px-3 py-1.5 text-[11px] font-bold text-white hover:bg-[#1E293B] disabled:opacity-60"
          >
            {savingConfig ? 'Menyimpan...' : status?.keyCount && keysInput.trim() ? 'Tambah Key & Simpan' : 'Simpan Pengaturan'}
          </button>
          {status?.keyCount && keysInput.trim() ? (
            <button
              type="button"
              disabled={savingConfig}
              onClick={() => void handleSaveConfig(true)}
              className="rounded-xl border border-[#E2E8F0] bg-white px-2.5 py-1.5 text-[11px] font-bold text-[#57534E] hover:bg-[#E2E8F0]"
            >
              Ganti Semua Key
            </button>
          ) : null}
          <button
            type="button"
            disabled={testingChar !== null}
            onClick={() => void handleTestVoice('kabayan')}
            className="inline-flex items-center gap-1 rounded-xl border border-[#E2E8F0] bg-white px-2.5 py-1.5 text-[11px] font-bold text-[#0F172A] hover:bg-[#E2E8F0] disabled:opacity-60"
          >
            {testingChar === 'kabayan' ? <Loader2 className="h-3 w-3 animate-spin" /> : <Play className="h-3 w-3 text-[#2563EB]" />}
            Test Kabayan
          </button>
          <button
            type="button"
            disabled={testingChar !== null}
            onClick={() => void handleTestVoice('iteung')}
            className="inline-flex items-center gap-1 rounded-xl border border-[#E2E8F0] bg-white px-2.5 py-1.5 text-[11px] font-bold text-[#0F172A] hover:bg-[#E2E8F0] disabled:opacity-60"
          >
            {testingChar === 'iteung' ? <Loader2 className="h-3 w-3 animate-spin" /> : <Play className="h-3 w-3 text-[#2563EB]" />}
            Test Iteung
          </button>
        </div>
      </div>

      {/* Cache & Batch Generator */}
      <div className="mt-3 rounded-2xl border border-[#E2E8F0] bg-white p-3">
        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="rounded-xl bg-[#F8FAFC] p-2">
            <div className="font-mono-num text-sm font-extrabold text-[#0F172A]">
              {status?.employeeReady ?? 0}/{status?.employeeTotal ?? 0}
            </div>
            <div className="text-[10px] font-semibold text-[#78716C]">Sapaan Karyawan</div>
          </div>
          <div className="rounded-xl bg-[#F8FAFC] p-2">
            <div className="font-mono-num text-sm font-extrabold text-[#0F172A]">
              {status?.phraseReady ?? 0}/{status?.phraseTotal ?? 0}
            </div>
            <div className="text-[10px] font-semibold text-[#78716C]">Kalimat Sunda</div>
          </div>
          <div className="rounded-xl bg-[#F8FAFC] p-2">
            <div className="font-mono-num text-sm font-extrabold text-[#0F172A]">
              {Math.max(status?.syllableReadyKabayan ?? 0, status?.syllableReadyIteung ?? 0)}/
              {status?.syllableTotalPerChar ?? 0}
            </div>
            <div className="text-[10px] font-semibold text-[#78716C]">Bank Vokal &amp; Suku Kata</div>
          </div>
        </div>

        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={Boolean(job?.running) || startingPack !== null}
            onClick={() => void handleGeneratePack('employees')}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#2563EB] px-3 py-1.5 text-[11px] font-bold text-white hover:bg-[#1D4ED8] disabled:opacity-60"
          >
            <Sparkles className="h-3.5 w-3.5" />
            Generate Sapaan Karyawan
          </button>
          <button
            type="button"
            disabled={Boolean(job?.running) || startingPack !== null}
            onClick={() => void handleGeneratePack('phrases')}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0F172A] px-3 py-1.5 text-[11px] font-bold text-white hover:bg-[#1E293B] disabled:opacity-60"
          >
            Generate Kalimat Sunda
          </button>
          <button
            type="button"
            disabled={Boolean(job?.running) || startingPack !== null}
            onClick={() => void handleGeneratePack('syllables')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-1.5 text-[11px] font-bold text-[#0F172A] hover:bg-[#E2E8F0] disabled:opacity-60"
          >
            Generate Bank Vokal &amp; Suku Kata (e / é / eu)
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
          <div className="mt-2.5 rounded-xl bg-[#F8FAFC] p-2.5 ring-1 ring-[#E2E8F0]">
            <div className="flex items-center justify-between text-[11px] font-bold text-[#0F172A]">
              <span className="flex items-center gap-1.5">
                {job.running ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#2563EB]" />
                ) : (
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                )}
                {job.running ? job.currentLabel || 'Memproses...' : 'Generate selesai'}
              </span>
              <span className="font-mono-num">
                {job.done}/{job.total} ({pct}%)
              </span>
            </div>
            <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-[#E2E8F0]">
              <div
                className="h-full rounded-full bg-[#2563EB] transition-all duration-300"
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
                          : 'bg-white text-[#57534E] ring-1 ring-[#E2E8F0]'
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

      {/* Tester Kata / Kalimat dari Bank Data & Master */}
      <form
        onSubmit={handlePlayFromBank}
        className="mt-3 rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] p-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-[11px] font-bold text-[#0F172A]">
              Tester Kata &amp; Kalimat (Berdasarkan Bank Data / Master)
            </div>
            <p className="text-[10px] text-[#78716C]">
              Ketik kata/nama apa saja (termasuk <b>e</b>, <b>é</b>, <b>eu</b>) — diputar langsung dari cache Bank Data (0 token).
            </p>
          </div>
          <div className="inline-flex rounded-xl border border-[#E2E8F0] bg-white p-0.5 text-[10px] font-bold">
            <button
              type="button"
              onClick={() => setBankTestChar('iteung')}
              className={`rounded-lg px-2.5 py-1 transition ${
                bankTestChar === 'iteung' ? 'bg-[#0F172A] text-white' : 'text-[#57534E]'
              }`}
            >
              Si Iteung
            </button>
            <button
              type="button"
              onClick={() => setBankTestChar('kabayan')}
              className={`rounded-lg px-2.5 py-1 transition ${
                bankTestChar === 'kabayan' ? 'bg-[#0F172A] text-white' : 'text-[#57534E]'
              }`}
            >
              Si Kabayan
            </button>
          </div>
        </div>

          <div className="flex flex-wrap gap-1.5">
            {['Euis', 'Geulis', 'Cecep', 'Dédi', 'Halo Kang', 'Wilujeng mulih, hatur nuhun tos damel keras dinten ieu. Ati-ati di jalan!'].map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setBankTestText(preset)}
                className="max-w-[200px] truncate rounded-lg border border-[#E2E8F0] bg-white px-2 py-0.5 text-[10px] font-semibold text-[#57534E] hover:border-[#2563EB] hover:text-[#2563EB]"
              >
                {preset.length > 26 ? `${preset.slice(0, 24)}…` : preset}
              </button>
            ))}
          </div>

          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <input
              type="text"
              value={bankTestText}
              onChange={(e) => setBankTestText(e.target.value)}
              placeholder="Ketik kata/kalimat Sunda (misal: Geulis, Euis, Halo Kang Asep)..."
              className="min-w-[180px] flex-1 rounded-xl border border-[#E2E8F0] bg-white px-3 py-1.5 text-[11px] font-semibold text-[#0F172A] outline-none focus:border-[#2563EB]"
            />
            <button
              type="submit"
              disabled={bankBusy || !bankTestText.trim()}
              className="inline-flex items-center gap-1 rounded-xl bg-[#2563EB] px-3.5 py-1.5 text-[11px] font-bold text-white hover:bg-[#1D4ED8] disabled:opacity-60"
            >
              {bankBusy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Play className="h-3 w-3" />}
              Putar dari Bank Data
            </button>
          </div>

        {bankResult && (
          <div className="mt-2 rounded-xl bg-white px-3 py-2 text-[10px] ring-1 ring-[#E2E8F0]">
            {bankResult.steps.length > 0 && (
              <div className="flex flex-wrap items-center gap-1">
                <span className="font-bold text-[#57534E]">
                  {bankResult.source === 'phrase'
                    ? 'Master Frasa:'
                    : bankResult.source === 'employee'
                      ? 'Master Sapaan:'
                      : 'Rangkaian Suku Kata:'}
                </span>
                {bankResult.steps.map((st, idx) => (
                  <span
                    key={`${st}-${idx}`}
                    className={`font-mono-num rounded-md px-1.5 py-0.5 font-bold ${
                      bankResult.ok ? 'bg-blue-50 text-blue-700' : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {st}
                  </span>
                ))}
              </div>
            )}
            {bankResult.error && (
              <div className="mt-1 font-semibold text-amber-800">{bankResult.error}</div>
            )}
          </div>
        )}

        <div className="mt-2.5 border-t border-[#E2E8F0] pt-2">
          <button
            type="button"
            onClick={() => setShowInv((v) => !v)}
            className="text-[10px] font-bold text-[#2563EB] hover:underline"
          >
            {showInv
              ? 'Sembunyikan Daftar Bank Data'
              : `Lihat Daftar Bank Data 1–4 Huruf (${status?.syllableTotalPerChar ?? 0} suku kata)`}
          </button>

          {showInv && invItems.length > 0 && (
            <div className="mt-2 max-h-48 space-y-2 overflow-y-auto rounded-xl bg-white p-2.5 ring-1 ring-[#E2E8F0]">
              {[
                { label: '3–4 Huruf (Suku Kata Lengkap)', min: 3 },
                { label: '2 Huruf (CV & VC)', exact: 2 },
                { label: '1 Huruf (Vokal & Konsonan)', exact: 1 },
              ].map((grp) => {
                const list = invItems.filter((it) =>
                  grp.min ? it.lenGroup >= grp.min : it.lenGroup === grp.exact
                );
                return (
                  <div key={grp.label}>
                    <div className="mb-1 text-[10px] font-bold text-[#57534E]">
                      {grp.label} ({list.filter((x) => x.cached).length}/{list.length} siap)
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {list.map((it) => (
                        <button
                          key={it.token}
                          type="button"
                          onClick={() => setBankTestText(it.spoken)}
                          title={it.cached ? 'Klik untuk uji' : 'Belum di-generate'}
                          className={`font-mono-num rounded px-1.5 py-0.5 text-[10px] font-semibold transition ${
                            it.cached
                              ? 'bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200 hover:bg-emerald-100'
                              : 'bg-slate-50 text-slate-400 ring-1 ring-slate-200 hover:text-slate-700'
                          }`}
                        >
                          {it.spoken}
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </form>
    </div>
  );
}
