import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const VOICE_CACHE_DIR = path.join(__dirname, '..', 'data', 'voice-cache');

if (!fs.existsSync(VOICE_CACHE_DIR)) {
  fs.mkdirSync(VOICE_CACHE_DIR, { recursive: true });
}

const GEMINI_TTS_MODEL = 'gemini-2.5-flash-preview-tts';
const GEMINI_TTS_URL = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_TTS_MODEL}:generateContent`;

export const VOICE_CHARACTERS = {
  kabayan: {
    id: 'kabayan',
    label: 'Si Kabayan (Pria Sunda)',
    voiceName: 'Puck',
    stylePrefix:
      'Ucapkan dengan suara pria dewasa yang ramah, santai, ceria, hangat, dan berlogat Sunda alami seperti tokoh Si Kabayan:',
  },
  iteung: {
    id: 'iteung',
    label: 'Si Iteung (Wanita Sunda)',
    voiceName: 'Kore',
    stylePrefix:
      'Ucapkan dengan suara wanita dewasa yang ramah, lembut, ceria, hangat, dan berlogat Sunda alami seperti tokoh Nyi Iteung:',
  },
};

export const SUNDA_PHRASES = {
  generic_kang: {
    text: 'Sampurasun Kang, mangga jempolna atuh!',
    charForCross: 'iteung',
  },
  generic_teh: {
    text: 'Sampurasun Téh, mangga dua ramona atuh!',
    charForCross: 'kabayan',
  },
  prefix_kang: {
    text: 'Halo Kang',
    charForCross: 'iteung',
  },
  prefix_teh: {
    text: 'Halo Téh',
    charForCross: 'kabayan',
  },
  suffix_thumb: {
    text: 'jempolna atuh!',
    charForCross: 'iteung',
  },
  suffix_two: {
    text: 'dua ramona atuh!',
    charForCross: 'kabayan',
  },
  ack_in_early: {
    text: 'Wah rajin pisan, sumping énjing kénéh! Mugia lancar damelna dinten ieu.',
    charForCross: 'iteung',
  },
  ack_in_ontime: {
    text: 'Hatur nuhun, absén lebet parantos kacatet! Sumanget damelna nya.',
    charForCross: 'iteung',
  },
  ack_in_late_kang: {
    text: 'Aduh Kang telat sakedik yeuh, énjing mah ulah telat deui nya! Hayu sumanget.',
    charForCross: 'iteung',
  },
  ack_in_late_teh: {
    text: 'Aduh Téh telat sakedik yeuh, énjing mah ulah telat deui nya! Hayu sumanget.',
    charForCross: 'kabayan',
  },
  ack_out: {
    text: 'Wilujeng mulih, hatur nuhun tos damel keras dinten ieu. Ati-ati di jalan!',
    charForCross: 'kabayan',
  },
  already_in: {
    text: 'Éh tos absén lebet tadi mah. Engké soré deui nya absén mulihna!',
    charForCross: 'iteung',
  },
  already_done: {
    text: 'Absén lebet sareng mulih dinten ieu tos lengkep. Wilujeng istirahat!',
    charForCross: 'kabayan',
  },
  overdue_lock_kang: {
    text: 'Punten Kang, aksés absén dikonci margi langkung ti dua puluh jam teu acan absén mulih. Mangga konfirmasi ka Admin heula nya!',
    charForCross: 'iteung',
  },
  overdue_lock_teh: {
    text: 'Punten Téh, aksés absén dikonci margi langkung ti dua puluh jam teu acan absén mulih. Mangga konfirmasi ka Admin heula nya!',
    charForCross: 'kabayan',
  },
};

export function formatSyllableDisplay(tok) {
  if (!tok) return '';
  if (tok === 'e2') return 'é';
  if (tok.endsWith('e2')) return `${tok.slice(0, -2)}é`;
  return tok;
}

export function getSyllableInventory() {
  // Sundanese distinguishes 3 'e' sounds: e (pepet: lebet), é / e' (taléng: Téh/soré), and eu (paneuleung: Iteung/peuyeum)
  const vowels = [
    { token: 'a', spoken: 'a', lenGroup: 1, hint: "Ucapkan vokal 'a' Sunda (seperti pada kata 'bapa') secara singkat, jelas, dan natural:" },
    { token: 'i', spoken: 'i', lenGroup: 1, hint: "Ucapkan vokal 'i' Sunda (seperti pada kata 'ibu') secara singkat, jelas, dan natural:" },
    { token: 'u', spoken: 'u', lenGroup: 1, hint: "Ucapkan vokal 'u' Sunda (seperti pada kata 'udu') secara singkat, jelas, dan natural:" },
    { token: 'e', spoken: 'e', lenGroup: 1, hint: "Ucapkan vokal 'e' pepet/lemah Bahasa Sunda (seperti bunyi 'e' pada kata 'lebet' atau 'damel') secara singkat, jelas, dan natural:" },
    { token: 'e2', spoken: 'é', lenGroup: 1, hint: "Ucapkan vokal 'é' (e taléng terang Bahasa Sunda, seperti bunyi 'é' pada kata 'Téh' atau 'soré') secara singkat, jelas, dan natural:" },
    { token: 'o', spoken: 'o', lenGroup: 1, hint: "Ucapkan vokal 'o' Sunda (seperti pada kata 'orang') secara singkat, jelas, dan natural:" },
    { token: 'eu', spoken: 'eu', lenGroup: 2, hint: "Ucapkan vokal khas Bahasa Sunda 'eu' (paneuleung, seperti bunyi 'eu' pada kata 'Iteung', 'peuyeum', atau 'teu') secara singkat, jelas, dan natural:" },
  ];

  // Open 2-3 letter CV syllables (C + a/i/u/e/é/o/eu)
  const cvGroups = {
    b: ['a', 'i', 'u', 'e', 'e2', 'o', 'eu'],
    c: ['a', 'i', 'u', 'e', 'e2', 'o', 'eu'],
    d: ['a', 'i', 'u', 'e', 'e2', 'o', 'eu'],
    f: ['a', 'i', 'u', 'e', 'o'],
    g: ['a', 'i', 'u', 'e', 'e2', 'o', 'eu'],
    h: ['a', 'i', 'u', 'e', 'e2', 'o', 'eu'],
    j: ['a', 'i', 'u', 'e', 'e2', 'o', 'eu'],
    k: ['a', 'i', 'u', 'e', 'e2', 'o', 'eu'],
    l: ['a', 'i', 'u', 'e', 'e2', 'o', 'eu'],
    m: ['a', 'i', 'u', 'e', 'e2', 'o', 'eu'],
    n: ['a', 'i', 'u', 'e', 'e2', 'o', 'eu'],
    p: ['a', 'i', 'u', 'e', 'e2', 'o', 'eu'],
    r: ['a', 'i', 'u', 'e', 'e2', 'o', 'eu'],
    s: ['a', 'i', 'u', 'e', 'e2', 'o', 'eu'],
    t: ['a', 'i', 'u', 'e', 'e2', 'o', 'eu'],
    w: ['a', 'i', 'u', 'e', 'e2', 'o', 'eu'],
    y: ['a', 'i', 'u', 'e', 'e2', 'o', 'eu'],
    ng: ['a', 'i', 'u', 'e', 'o', 'eu'],
    ny: ['a', 'i', 'u', 'e', 'o', 'eu'],
  };

  const syllables = [];
  for (const [cons, vs] of Object.entries(cvGroups)) {
    for (const v of vs) {
      const token = `${cons}${v}`;
      const spoken = formatSyllableDisplay(token);
      syllables.push({
        token,
        spoken,
        lenGroup: v === 'eu' || cons.length > 1 ? 3 : 2,
        hint:
          v === 'eu'
            ? `Ucapkan suku kata Bahasa Sunda '${spoken}' dengan vokal 'eu' khas Sunda (seperti pada kata 'Iteung'/'peuyeum') secara singkat dan lembut:`
            : v === 'e2'
              ? `Ucapkan suku kata '${spoken}' (e taléng terang, seperti pada 'Téh'/'Dédi') secara singkat, jelas, dan natural:`
              : `Ucapkan suku kata '${spoken}' secara singkat, jelas, lembut, seperti bagian dari nama orang:`,
      });
    }
  }

  // 2-3 letter VC syllables (smooth vowel + consonant endings like Di-an, Eu-is)
  const vcTokens = [
    'an', 'in', 'un', 'en', 'on',
    'ar', 'ir', 'ur', 'er', 'or',
    'as', 'is', 'us', 'es', 'os',
    'at', 'it', 'ut', 'et', 'ot',
    'ak', 'ik', 'uk', 'ek', 'ok',
    'al', 'il', 'ul', 'el', 'ol',
    'am', 'im', 'um', 'em', 'om',
    'ah', 'ih', 'uh', 'eh', 'oh',
    'ap', 'ip', 'up', 'ep',
    'ang', 'ing', 'ung', 'eng', 'ong',
  ];
  for (const vc of vcTokens) {
    syllables.push({
      token: vc,
      spoken: vc,
      lenGroup: vc.length >= 3 ? 3 : 2,
      hint: `Ucapkan suku kata '${vc}' secara singkat, jelas, dan natural seperti akhiran nama orang:`,
    });
  }

  // Common 3-4 letter CVC & cluster syllables for Indonesian & Sundanese names
  const multiCvcTokens = [
    'kang', 'teh', 'mas', 'mbak',
    'bang', 'dang', 'gang', 'mang', 'nang', 'pang', 'rang', 'sang', 'tang', 'wang', 'yang',
    'dung', 'gung', 'kung', 'mung', 'nung', 'pung', 'rung', 'sung', 'tung',
    'bing', 'king', 'ling', 'ming', 'ning', 'ping', 'ring', 'sing', 'ting', 'wing',
    'ban', 'dan', 'gan', 'han', 'jan', 'kan', 'man', 'nan', 'pan', 'ran', 'san', 'tan', 'wan', 'yan',
    'bin', 'din', 'kin', 'lin', 'min', 'pin', 'rin', 'sin', 'tin', 'win',
    'gun', 'bun', 'mun', 'sun', 'tun', 'yun', 'ngun',
    'bar', 'dar', 'har', 'jar', 'kar', 'mar', 'nar', 'sar', 'tar', 'war',
    'bah', 'kah', 'mah', 'nah', 'rah', 'sah', 'tah', 'wah', 'yah',
    'dat', 'mat', 'nat', 'pat', 'rat', 'sat', 'tat',
    'das', 'gus', 'lis', 'mis', 'nas', 'nis', 'nus', 'ras', 'ris', 'rus', 'sis', 'tas', 'tis', 'tus', 'wis', 'yus',
    'cep', 'dep', 'sep', 'bud', 'ded', 'ted',
    'put', 'kut', 'mut', 'rut', 'sut', 'tut',
    'hal', 'jal', 'kal', 'mal', 'pal', 'sal', 'tal', 'wal',
    'fak', 'hak', 'jak', 'kak', 'lak', 'mak', 'pak', 'rak', 'sak', 'tak', 'wak', 'yak',
    'dik', 'fik', 'hik', 'lik', 'mik', 'nik', 'rik', 'sik', 'tik', 'wik',
    'pra', 'tri', 'sri', 'bra', 'dra', 'gro', 'pri', 'bri',
  ];
  for (const cvc of multiCvcTokens) {
    syllables.push({
      token: cvc,
      spoken: cvc,
      lenGroup: cvc.length >= 4 ? 4 : 3,
      hint: `Ucapkan suku kata '${cvc}' secara utuh, singkat, lembut, dengan logat Sunda alami seperti nama atau sapaan:`,
    });
  }

  // Fallback 1-letter codas
  const codas = ['k', 'l', 'm', 'n', 'p', 'r', 's', 't', 'ng', 'ny', 'b', 'd', 'g', 'h', 'j', 'f', 'w', 'y', 'z', 'c', 'v'];
  for (const c of codas) {
    syllables.push({
      token: c,
      spoken: c,
      lenGroup: 1,
      hint: `Ucapkan bunyi konsonan '${c}' secara singkat dan halus sebagai akhiran suku kata:`,
    });
  }

  return [...vowels, ...syllables];
}

export function parseGeminiKeys(raw) {
  if (!raw) return [];
  const items = Array.isArray(raw) ? raw : String(raw).split(/[\r\n,;]+/);
  const seen = new Set();
  const out = [];
  for (const item of items) {
    const trimmed = String(item || '').trim();
    if (trimmed && !seen.has(trimmed)) {
      seen.add(trimmed);
      out.push(trimmed);
    }
  }
  return out;
}

export function maskApiKey(key) {
  if (!key || key.length < 10) return '****';
  return `${key.slice(0, 6)}...${key.slice(-4)}`;
}

export function resolveCharacterForGender(mode, gender) {
  if (mode === 'kabayan') return 'kabayan';
  if (mode === 'iteung') return 'iteung';
  // 'cross': Si Iteung nyapa Kang (L), Si Kabayan nyapa Teh (P)
  return gender === 'P' ? 'kabayan' : 'iteung';
}

export function sanitizeClipId(clipId) {
  return String(clipId || '').replace(/[^a-zA-Z0-9_-]/g, '_');
}

export function getClipFilePath(clipId) {
  return path.join(VOICE_CACHE_DIR, `${sanitizeClipId(clipId)}.wav`);
}

export function hasCachedClip(clipId) {
  return fs.existsSync(getClipFilePath(clipId));
}

export function buildEmployeeGreetingClipId(employeeId, charId) {
  return sanitizeClipId(`emp_${employeeId}_${charId}`);
}

export function buildEmployeeGreetingText(employee) {
  const firstName = String(employee?.name || '').trim().split(/\s+/)[0] || 'Rekan';
  if (employee?.gender === 'P') {
    return `Halo Teh ${firstName}, dua ramona atuh!`;
  }
  return `Halo Kang ${firstName}, jempolna atuh!`;
}

function trimPcmSilence(pcmBuffer, sampleRate = 24000) {
  const bytesPerSample = 2;
  const totalSamples = Math.floor(pcmBuffer.length / bytesPerSample);
  if (totalSamples < 400) return pcmBuffer;

  const threshold = 180;
  let startSample = 0;
  while (startSample < totalSamples - 1) {
    if (Math.abs(pcmBuffer.readInt16LE(startSample * 2)) > threshold) break;
    startSample++;
  }
  let endSample = totalSamples - 1;
  while (endSample > startSample) {
    if (Math.abs(pcmBuffer.readInt16LE(endSample * 2)) > threshold) break;
    endSample--;
  }

  const padSamples = Math.floor(sampleRate * 0.018);
  const slicedStart = Math.max(0, startSample - padSamples);
  const slicedEnd = Math.min(totalSamples, endSample + padSamples);
  if (slicedEnd <= slicedStart) return pcmBuffer;
  return pcmBuffer.subarray(slicedStart * 2, slicedEnd * 2);
}

export function pcmToWavBuffer(rawBuffer, mimeType = 'audio/pcm;rate=24000', trimSilence = false) {
  const lower = String(mimeType || '').toLowerCase();
  if (lower.includes('wav')) {
    return rawBuffer;
  }

  const rateMatch = lower.match(/rate=(\d+)/);
  const sampleRate = rateMatch ? Number(rateMatch[1]) : 24000;
  const pcmData = trimSilence ? trimPcmSilence(rawBuffer, sampleRate) : rawBuffer;

  const numChannels = 1;
  const bitsPerSample = 16;
  const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const dataSize = pcmData.length;

  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + dataSize, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16); // PCM fmt chunk size
  header.writeUInt16LE(1, 20); // PCM format
  header.writeUInt16LE(numChannels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36);
  header.writeUInt32LE(dataSize, 40);

  return Buffer.concat([header, pcmData]);
}

async function callGeminiTts({ apiKey, promptText, voiceName, trimSilence = false }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25000);
  try {
    const res = await fetch(GEMINI_TTS_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify({
        contents: [{ parts: [{ text: promptText }] }],
        generationConfig: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName },
            },
          },
        },
      }),
      signal: controller.signal,
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = data?.error?.message || `HTTP ${res.status}`;
      return {
        ok: false,
        status: res.status,
        error: msg,
        permanentFail: res.status === 400 || res.status === 401 || res.status === 403,
        rateLimited: res.status === 429,
      };
    }

    const parts = data?.candidates?.[0]?.content?.parts || [];
    const audioPart = parts.find((p) => p?.inlineData?.data);
    if (!audioPart?.inlineData?.data) {
      return {
        ok: false,
        status: 502,
        error: 'Gemini tidak mengembalikan data audio.',
        permanentFail: false,
        rateLimited: false,
      };
    }

    const rawBuf = Buffer.from(audioPart.inlineData.data, 'base64');
    const wavBuf = pcmToWavBuffer(rawBuf, audioPart.inlineData.mimeType || '', trimSilence);
    return { ok: true, wavBuffer: wavBuf };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      error: err?.name === 'AbortError' ? 'Timeout koneksi ke Gemini API' : err?.message || 'Network error',
      permanentFail: false,
      rateLimited: false,
    };
  } finally {
    clearTimeout(timer);
  }
}

function hashTextKey(text, charId) {
  return crypto.createHash('sha1').update(`${charId}:${text}`).digest('hex').slice(0, 12);
}

/**
 * Multi-key failover TTS synthesizer.
 * Tries each available key in sequence; marks dead/rate-limited keys so subsequent items skip straight to healthy keys.
 */
export async function synthesizeWithFailover({
  keys,
  keyStates,
  promptText,
  voiceName,
  trimSilence = false,
}) {
  if (!keys || keys.length === 0) {
    return { ok: false, error: 'Belum ada Gemini API Key yang dimasukkan.' };
  }

  let lastError = 'Semua Gemini API Key gagal merespons.';
  const now = Date.now();

  for (let i = 0; i < keys.length; i++) {
    const state = keyStates[i];
    if (state.status === 'dead') continue;
    if (state.status === 'cooldown' && state.cooldownUntil > now) continue;

    const result = await callGeminiTts({ apiKey: keys[i], promptText, voiceName, trimSilence });
    if (result.ok) {
      state.status = 'healthy';
      state.lastError = '';
      state.successCount = (state.successCount || 0) + 1;
      return { ok: true, wavBuffer: result.wavBuffer, keyIndex: i };
    }

    lastError = `Key #${i + 1} (${maskApiKey(keys[i])}): ${result.error}`;
    state.lastError = result.error;
    state.failCount = (state.failCount || 0) + 1;

    if (result.permanentFail) {
      state.status = 'dead';
    } else if (result.rateLimited) {
      state.status = 'cooldown';
      state.cooldownUntil = Date.now() + 65000;
    } else {
      state.status = 'error';
    }
  }

  return { ok: false, error: lastError };
}

const VALID_SYLLABLE_TOKENS = new Set(getSyllableInventory().map((s) => s.token));
const VOWEL_CHARS = new Set(['a', 'i', 'u', 'e', 'E', 'o']);

export function analyzeWordSyllables(word, charId) {
  const clean = String(word || '')
    .toLowerCase()
    .replace(/[éè]/g, 'E')
    .replace(/e'/g, 'E')
    .replace(/[^a-zE]/g, '');
  if (!clean) return { tokens: [], missing: [], unmapped: [] };

  const tokens = [];
  const missing = [];
  const unmapped = [];
  const hasToken = (tok) => VALID_SYLLABLE_TOKENS.has(tok);

  let i = 0;
  while (i < clean.length) {
    const candidates = [];

    // 4-char & 3-char & 2-char slice candidates (longest first)
    for (const len of [4, 3, 2]) {
      const slice = clean.slice(i, i + len);
      if (slice.length !== len) continue;

      if (len === 2 && slice[1] === 'E' && /^[a-z]$/.test(slice[0])) {
        candidates.push({ tok: `${slice[0]}e2`, len: 2, endsVowel: true });
      }
      if (!slice.includes('E')) {
        const lastChar = slice[slice.length - 1];
        const endsVowel = VOWEL_CHARS.has(lastChar);
        // Maximal Onset Principle: avoid splitting C before a vowel if a longer onset works cleanly
        const nextChar = clean[i + len];
        const nextIsVowel = nextChar ? VOWEL_CHARS.has(nextChar) : false;
        if (!(!endsVowel && nextIsVowel)) {
          candidates.push({ tok: slice, len, endsVowel });
        }
      }
    }

    // 1-char fallback
    const uni = clean[i];
    if (uni === 'E') {
      candidates.push({ tok: 'e2', len: 1, endsVowel: true }, { tok: 'e', len: 1, endsVowel: true });
    } else {
      candidates.push({ tok: uni, len: 1, endsVowel: VOWEL_CHARS.has(uni) });
    }

    const validCands = candidates.filter((c) => hasToken(c.tok));
    if (validCands.length === 0) {
      unmapped.push(uni);
      i += 1;
      continue;
    }

    const cached = validCands.find((c) => hasCachedClip(`syl_${charId}_${c.tok}`));
    const chosen = cached || validCands[0];
    tokens.push(chosen.tok);
    if (!cached) missing.push(`${formatSyllableDisplay(chosen.tok)} (${chosen.tok})`);
    i += chosen.len;
  }

  return { tokens, missing, unmapped };
}

export function splitNameToSyllableTokens(firstName, charId) {
  const res = analyzeWordSyllables(firstName, charId);
  return res.missing.length === 0 && res.unmapped.length === 0 ? res.tokens : [];
}

export class VoiceBatchManager {
  constructor() {
    this.job = {
      running: false,
      pack: null,
      total: 0,
      done: 0,
      generated: 0,
      skipped: 0,
      failed: 0,
      currentLabel: '',
      lastError: '',
      startedAt: null,
      finishedAt: null,
      keyStates: [],
    };
  }

  getCacheSummary(employees = [], characterMode = 'cross') {
    const files = fs.existsSync(VOICE_CACHE_DIR)
      ? fs.readdirSync(VOICE_CACHE_DIR).filter((f) => f.endsWith('.wav'))
      : [];

    const employeeReady = employees.filter((e) => {
      const charId = resolveCharacterForGender(characterMode, e.gender);
      return hasCachedClip(buildEmployeeGreetingClipId(e.id, charId));
    }).length;

    const phraseReady = Object.keys(SUNDA_PHRASES).filter((k) => {
      const charId =
        characterMode === 'cross' ? SUNDA_PHRASES[k].charForCross : characterMode;
      return hasCachedClip(`phrase_${k}_${charId}`);
    }).length;

    const syllInv = getSyllableInventory();
    const syllableReadyKabayan = syllInv.filter((s) => hasCachedClip(`syl_kabayan_${s.token}`)).length;
    const syllableReadyIteung = syllInv.filter((s) => hasCachedClip(`syl_iteung_${s.token}`)).length;

    return {
      totalWavFiles: files.length,
      employeeReady,
      employeeTotal: employees.length,
      phraseReady,
      phraseTotal: Object.keys(SUNDA_PHRASES).length,
      syllableTotalPerChar: syllInv.length,
      syllableReadyKabayan,
      syllableReadyIteung,
      job: this.job,
    };
  }

  async startBatch({ pack = 'core', keys, employees = [], characterMode = 'cross', force = false, onProgress }) {
    if (this.job.running) {
      return { started: false, error: 'Proses generate suara sedang berjalan.' };
    }
    if (!keys || keys.length === 0) {
      return { started: false, error: 'Masukkan minimal 1 Gemini API Key terlebih dahulu.' };
    }

    const tasks = [];

    if (pack === 'employees' || pack === 'core' || pack === 'all') {
      // 1. Active employees only
      for (const emp of employees) {
        const charId = resolveCharacterForGender(characterMode, emp.gender);
        const charCfg = VOICE_CHARACTERS[charId];
        const clipId = buildEmployeeGreetingClipId(emp.id, charId);
        const spoken = buildEmployeeGreetingText(emp);
        tasks.push({
          clipId,
          label: `Sapaan ${emp.name} (${charId})`,
          voiceName: charCfg.voiceName,
          promptText: `${charCfg.stylePrefix} "${spoken}"`,
          trimSilence: false,
        });
      }
    }

    if (pack === 'phrases' || pack === 'core' || pack === 'all') {
      // 2. Sundanese common phrases matching active characterMode (avoids redundant 2x API calls)
      for (const [phraseKey, cfg] of Object.entries(SUNDA_PHRASES)) {
        const charId = characterMode === 'cross' ? cfg.charForCross : characterMode;
        const charCfg = VOICE_CHARACTERS[charId];
        tasks.push({
          clipId: `phrase_${phraseKey}_${charId}`,
          label: `Frasa ${phraseKey} (${charId})`,
          voiceName: charCfg.voiceName,
          promptText: `${charCfg.stylePrefix} "${cfg.text}"`,
          trimSilence: false,
        });
      }
    }

    if (pack === 'syllables' || pack === 'all') {
      const syllInv = getSyllableInventory();
      const charsToGen = characterMode === 'cross' ? ['kabayan', 'iteung'] : [characterMode];
      for (const charId of charsToGen) {
        const charCfg = VOICE_CHARACTERS[charId];
        for (const item of syllInv) {
          const spoken = item.spoken || item.token;
          tasks.push({
            clipId: `syl_${charId}_${item.token}`,
            label: `Suku kata '${spoken}' (${charId})`,
            voiceName: charCfg.voiceName,
            promptText: `${charCfg.stylePrefix} ${item.hint} "${spoken}"`,
            trimSilence: true,
          });
        }
      }
    }

    this.job = {
      running: true,
      pack,
      total: tasks.length,
      done: 0,
      generated: 0,
      skipped: 0,
      failed: 0,
      currentLabel: 'Memulai generate...',
      lastError: '',
      startedAt: new Date().toISOString(),
      finishedAt: null,
      keyStates: keys.map((k, idx) => ({
        index: idx + 1,
        masked: maskApiKey(k),
        status: 'ready',
        successCount: 0,
        failCount: 0,
        lastError: '',
        cooldownUntil: 0,
      })),
    };

    if (onProgress) onProgress(this.job);

    // Run asynchronously in background so HTTP responds immediately (prevents Cloudflare 524 timeouts)
    void (async () => {
      try {
        for (const task of tasks) {
          this.job.currentLabel = task.label;
          if (!force && hasCachedClip(task.clipId)) {
            this.job.skipped++;
            this.job.done++;
            continue;
          }

          const res = await synthesizeWithFailover({
            keys,
            keyStates: this.job.keyStates,
            promptText: task.promptText,
            voiceName: task.voiceName,
            trimSilence: task.trimSilence,
          });

          if (res.ok) {
            fs.writeFileSync(getClipFilePath(task.clipId), res.wavBuffer);
            this.job.generated++;
          } else {
            this.job.failed++;
            this.job.lastError = res.error;
            // Stop early if all keys are permanently dead or every key is in cooldown
            const allBlocked = this.job.keyStates.every(
              (ks) => ks.status === 'dead' || (ks.status === 'cooldown' && ks.cooldownUntil > Date.now())
            );
            if (allBlocked) {
              this.job.done++;
              break;
            }
          }
          this.job.done++;
          if (onProgress && this.job.done % 3 === 0) onProgress(this.job);
          // Small courtesy gap between calls
          await new Promise((r) => setTimeout(r, 250));
        }
      } finally {
        this.job.running = false;
        this.job.currentLabel = '';
        this.job.finishedAt = new Date().toISOString();
        if (onProgress) onProgress(this.job);
      }
    })();

    return { started: true, total: tasks.length };
  }

  async ensureDynamicSentence({ text, charId = 'iteung', keys = [] }) {
    const clipId = `dyn_${charId}_${hashTextKey(text, charId)}`;
    if (hasCachedClip(clipId)) {
      return { ok: true, clipId, cached: true };
    }
    if (!keys || keys.length === 0) {
      return { ok: false, error: 'Tidak ada API key tersedia' };
    }
    const charCfg = VOICE_CHARACTERS[charId] || VOICE_CHARACTERS.iteung;
    const keyStates = keys.map((k, idx) => ({
      index: idx + 1,
      masked: maskApiKey(k),
      status: 'ready',
      successCount: 0,
      failCount: 0,
      lastError: '',
      cooldownUntil: 0,
    }));
    const res = await synthesizeWithFailover({
      keys,
      keyStates,
      promptText: `${charCfg.stylePrefix} "${text}"`,
      voiceName: charCfg.voiceName,
      trimSilence: false,
    });
    if (!res.ok) return { ok: false, error: res.error };
    fs.writeFileSync(getClipFilePath(clipId), res.wavBuffer);
    return { ok: true, clipId, cached: false };
  }

  async ensureEmployeeVoiceCached(emp, characterMode = 'cross', keys = []) {
    if (!emp || !emp.id || !keys || keys.length === 0) return null;
    const charId = resolveCharacterForGender(characterMode, emp.gender);
    const clipId = buildEmployeeGreetingClipId(emp.id, charId);
    if (hasCachedClip(clipId)) return { ok: true, clipId, cached: true };

    const charCfg = VOICE_CHARACTERS[charId] || VOICE_CHARACTERS.iteung;
    const spoken = buildEmployeeGreetingText(emp);
    const keyStates = keys.map((k, idx) => ({
      index: idx + 1,
      masked: maskApiKey(k),
      status: 'ready',
      successCount: 0,
      failCount: 0,
      lastError: '',
      cooldownUntil: 0,
    }));
    const res = await synthesizeWithFailover({
      keys,
      keyStates,
      promptText: `${charCfg.stylePrefix} "${spoken}"`,
      voiceName: charCfg.voiceName,
      trimSilence: false,
    });
    if (!res.ok) return { ok: false, error: res.error };
    fs.writeFileSync(getClipFilePath(clipId), res.wavBuffer);
    return { ok: true, clipId, cached: false };
  }

  resolvePlaybackPlan({ employee, gender = 'L', name = '', actionType = 'greeting', characterMode = 'cross' }) {
    const resolvedGender = employee?.gender || gender;
    const resolvedName = employee?.name || name;
    const firstName = String(resolvedName || '').trim().split(/\s+/)[0] || '';
    const charId = resolveCharacterForGender(characterMode, resolvedGender);

    if (actionType === 'greeting') {
      if (employee?.id) {
        const empClipId = buildEmployeeGreetingClipId(employee.id, charId);
        if (hasCachedClip(empClipId)) {
          return { mode: 'clip', charId, clipUrls: [`/api/voice/clip/${empClipId}`] };
        }
      }

      // Offline syllable stitch fallback (prefix + a-i-u-e-o/syllables + suffix)
      const prefixId = resolvedGender === 'P' ? `phrase_prefix_teh_${charId}` : `phrase_prefix_kang_${charId}`;
      const suffixId = resolvedGender === 'P' ? `phrase_suffix_two_${charId}` : `phrase_suffix_thumb_${charId}`;
      if (firstName && hasCachedClip(prefixId) && hasCachedClip(suffixId)) {
        const tokens = splitNameToSyllableTokens(firstName, charId);
        if (tokens.length > 0) {
          return {
            mode: 'stitch',
            charId,
            clipUrls: [
              `/api/voice/clip/${prefixId}`,
              ...tokens.map((t) => `/api/voice/clip/syl_${charId}_${t}`),
              `/api/voice/clip/${suffixId}`,
            ],
          };
        }
      }

      // Generic Sundanese greeting wav fallback
      const genId = resolvedGender === 'P' ? `phrase_generic_teh_${charId}` : `phrase_generic_kang_${charId}`;
      if (hasCachedClip(genId)) {
        return { mode: 'clip', charId, clipUrls: [`/api/voice/clip/${genId}`] };
      }

      const fallbackText = resolvedGender === 'P'
        ? `Halo Teh ${firstName || ''}, dua ramona atuh!`.trim()
        : `Halo Kang ${firstName || ''}, jempolna atuh!`.trim();
      return { mode: 'browser_tts', charId, text: fallbackText };
    }

    const resolvedActionKey =
      actionType === 'ack_in_late'
        ? resolvedGender === 'P'
          ? 'ack_in_late_teh'
          : 'ack_in_late_kang'
        : actionType === 'locked_20h'
          ? resolvedGender === 'P'
            ? 'overdue_lock_teh'
            : 'overdue_lock_kang'
          : actionType;
    const phraseCfg = SUNDA_PHRASES[resolvedActionKey];
    if (phraseCfg) {
      const phraseChar = characterMode === 'cross' ? phraseCfg.charForCross : characterMode;
      const phraseClipId = `phrase_${resolvedActionKey}_${phraseChar}`;
      if (hasCachedClip(phraseClipId)) {
        return { mode: 'clip', charId: phraseChar, clipUrls: [`/api/voice/clip/${phraseClipId}`] };
      }
      return { mode: 'browser_tts', charId: phraseChar, text: phraseCfg.text };
    }

    return { mode: 'browser_tts', charId, text: '' };
  }

  resolveBankTestForText({ text, charId = 'iteung', employees = [] }) {
    const raw = String(text || '').trim();
    if (!raw) {
      return { ok: false, mode: 'missing', charId, clipUrls: [], steps: [], missingTokens: [], error: 'Masukkan kata atau kalimat terlebih dahulu.' };
    }

    const norm = (s) =>
      String(s || '')
        .toLowerCase()
        .replace(/[éè]/g, 'e')
        .replace(/[^a-z0-9\s]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

    const cleanInput = norm(raw);

    // 1. Exact match in SUNDA_PHRASES (e.g. "Wilujeng mulih..." or phrase key)
    for (const [k, cfg] of Object.entries(SUNDA_PHRASES)) {
      if (cleanInput === norm(k.replace(/_/g, ' ')) || cleanInput === norm(cfg.text)) {
        const clipId = `phrase_${k}_${charId}`;
        if (hasCachedClip(clipId)) {
          return {
            ok: true,
            mode: 'clip',
            source: 'phrase',
            charId,
            clipUrls: [`/api/voice/clip/${clipId}`],
            steps: [`Frasa: ${cfg.text}`],
            missingTokens: [],
          };
        }
      }
    }

    // 2. Cached employee greeting match ("Halo Kang Budi" or "Sapaan Budi")
    for (const emp of employees) {
      const first = String(emp.name || '').trim().split(/\s+/)[0] || '';
      const firstNorm = norm(first);
      const fullNorm = norm(emp.name);
      const greetingNorm = norm(buildEmployeeGreetingText(emp));
      if (
        cleanInput === greetingNorm ||
        cleanInput === `halo kang ${firstNorm}` ||
        cleanInput === `halo teh ${firstNorm}` ||
        cleanInput === `sapaan ${firstNorm}` ||
        cleanInput === `sapaan ${fullNorm}`
      ) {
        const empClipId = buildEmployeeGreetingClipId(emp.id, charId);
        if (hasCachedClip(empClipId)) {
          return {
            ok: true,
            mode: 'clip',
            source: 'employee',
            charId,
            clipUrls: [`/api/voice/clip/${empClipId}`],
            steps: [`Sapaan Master: ${emp.name}`],
            missingTokens: [],
          };
        }
      }
    }

    // 3. Phrase chunks + Bank Data syllable stitching per word
    const words = raw.split(/\s+/).filter(Boolean);
    const clipUrls = [];
    const steps = [];
    const missingTokens = [];

    const chunkPhrases = [
      { words: ['halo', 'kang'], key: 'prefix_kang', label: 'Halo Kang' },
      { words: ['halo', 'teh'], key: 'prefix_teh', label: 'Halo Téh' },
      { words: ['jempolna', 'atuh'], key: 'suffix_thumb', label: 'jempolna atuh' },
      { words: ['dua', 'ramona', 'atuh'], key: 'suffix_two', label: 'dua ramona atuh' },
    ];

    let idx = 0;
    while (idx < words.length) {
      let matchedChunk = null;
      for (const cp of chunkPhrases) {
        if (idx + cp.words.length <= words.length) {
          const sliceNorm = words.slice(idx, idx + cp.words.length).map((w) => norm(w));
          if (cp.words.every((w, wi) => sliceNorm[wi] === w)) {
            const clipId = `phrase_${cp.key}_${charId}`;
            if (hasCachedClip(clipId)) {
              matchedChunk = { clipId, len: cp.words.length, label: cp.label };
              break;
            }
          }
        }
      }
      if (matchedChunk) {
        clipUrls.push(`/api/voice/clip/${matchedChunk.clipId}`);
        steps.push(matchedChunk.label);
        idx += matchedChunk.len;
        continue;
      }

      const w = words[idx];
      const analyzed = analyzeWordSyllables(w, charId);
      for (const tok of analyzed.tokens) {
        const clipId = `syl_${charId}_${tok}`;
        if (hasCachedClip(clipId)) {
          clipUrls.push(`/api/voice/clip/${clipId}`);
        }
        steps.push(formatSyllableDisplay(tok));
      }
      for (const m of analyzed.missing) missingTokens.push(m);
      for (const u of analyzed.unmapped) missingTokens.push(`huruf "${u}"`);
      idx += 1;
    }

    const ok = clipUrls.length > 0 && missingTokens.length === 0;
    return {
      ok,
      mode: clipUrls.length === 1 ? 'clip' : 'stitch',
      source: 'bank',
      charId,
      clipUrls: ok ? clipUrls : [],
      steps,
      missingTokens,
      error: ok
        ? undefined
        : missingTokens.length > 0
          ? `Audio belum ada di Bank Data untuk: ${missingTokens.join(', ')}. Generate Bank Vokal & Suku Kata terlebih dahulu agar bisa diputar offline.`
          : 'Tidak ada suku kata yang dapat diputar.',
    };
  }

  clearCache() {
    if (!fs.existsSync(VOICE_CACHE_DIR)) return 0;
    const files = fs.readdirSync(VOICE_CACHE_DIR).filter((f) => f.endsWith('.wav'));
    for (const f of files) {
      fs.unlinkSync(path.join(VOICE_CACHE_DIR, f));
    }
    return files.length;
  }
}

export const voiceManager = new VoiceBatchManager();
