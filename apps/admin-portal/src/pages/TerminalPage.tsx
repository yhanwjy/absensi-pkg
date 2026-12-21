import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowLeft,
  Camera,
  CheckCircle2,
  Clock,
  Hand,
  Loader2,
  Lock,
  Maximize2,
  Minimize2,
  PauseCircle,
  QrCode,
  RefreshCw,
  ScanFace,
  ShieldCheck,
  Smartphone,
  ThumbsUp,
  Unlock,
  UserPlus,
  Users,
  Volume2,
  VolumeX,
  X,
  XCircle,
} from 'lucide-react';
import {
  type AppSettings,
  type AttendanceRecord,
  type DashboardData,
  type Employee,
  type FaceDescriptorItem,
  type Shift,
  captureSquareThumbnail,
  detectAndExtractFace,
  formatDurationMinutes,
  getAuthToken,
  getInitials,
  getKioskKey,
  hydrateKioskKeyFromIdb,
  loadFaceModels,
  matchFaceDescriptor,
  setKioskKey,
  useFastQuery,
} from '@absensi/shared';
import { QRCodeSVG } from 'qrcode.react';
import { BrandMark } from '../components/BrandMark';
import { EmployeeSelect } from '../components/EmployeeSelect';
import { playChime } from '../utils/sound';
import {
  type HandPose,
  detectHandPoseFromVideo,
  loadHandLandmarker,
  speakTerminalVoice,
} from '../utils/gestureAndVoice';

interface FeedbackBanner {
  ok: boolean;
  isWarning?: boolean;
  infoOnly?: boolean;
  title: string;
  subtitle: string;
  motivation?: string;
  employeeName?: string;
  nik?: string;
  time?: string;
  photo?: string | null;
}

interface PendingChallenge {
  employee: FaceDescriptorItem;
  confidencePct: number;
  thumb: string | null;
  requiredPose: 'THUMBS_UP' | 'TWO_FINGERS';
  expiresAt: number;
}

interface TerminalPageProps {
  sseConnected: boolean;
  onSwitchToPortal: () => void;
  kioskLocked?: boolean;
}

export default function TerminalPage({ sseConnected, onSwitchToPortal, kioskLocked = false }: TerminalPageProps) {
  const [now, setNow] = useState(() => new Date());
  const streamRef = useRef<MediaStream | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const overlayRef = useRef<HTMLCanvasElement | null>(null);
  const modalVideoRef = useRef<HTMLVideoElement | null>(null);
  const modalOverlayRef = useRef<HTMLCanvasElement | null>(null);

  const [modelsReady, setModelsReady] = useState(false);
  const [handReady, setHandReady] = useState(false);
  const [camActive, setCamActive] = useState(false);
  const [camError, setCamError] = useState<string | null>(null);
  const [faceHint, setFaceHint] = useState('Arahkan wajah ke kamera');

  // 2-Step Verification Challenge
  const [pendingChallenge, setPendingChallenge] = useState<PendingChallenge | null>(null);
  const [challengeRemainingSec, setChallengeRemainingSec] = useState(0);
  const [detectedPoseLabel, setDetectedPoseLabel] = useState<HandPose>('NONE');
  const poseStreakRef = useRef(0);

  // Admin Face Gate & Enrollment Panel
  const [adminGateOpen, setAdminGateOpen] = useState(false);
  const [resumePausedUntil, setResumePausedUntil] = useState(0);
  const [verifiedAdmin, setVerifiedAdmin] = useState<FaceDescriptorItem | null>(null);
  const [adminGateStatus, setAdminGateStatus] = useState(
    'Hadapkan wajah Admin Terminal ke kamera untuk membuka panel pendaftaran.'
  );
  const [enrollTab, setEnrollTab] = useState<'existing' | 'new'>('existing');
  const [enrollTargetId, setEnrollTargetId] = useState<number>(1);
  const [enrollBusy, setEnrollBusy] = useState(false);
  const [enrollStatus, setEnrollStatus] = useState('');
  const [enrollError, setEnrollError] = useState(false);
  const [newEmpForm, setNewEmpForm] = useState({
    nik: '',
    name: '',
    email: '',
    department: 'Teknologi & Sistem',
    role: '',
    gender: 'L' as 'L' | 'P',
    shift_id: 1,
  });

  const lastAutoClockRef = useRef<Record<string, number>>({});
  const lastAlreadyNotifiedRef = useRef<Record<string, number>>({});
  const lastOverdueNotifiedRef = useRef<Record<string, number>>({});
  const [submitting, setSubmitting] = useState(false);
  const [soundOn, setSoundOn] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [feedback, setFeedback] = useState<FeedbackBanner | null>(null);

  const { data: employees = [], refresh: refreshEmps } = useFastQuery<Employee[]>(
    'emp:quick',
    '/api/employees/quick-list'
  );
  const { data: shifts = [] } = useFastQuery<Shift[]>('shifts:all', '/api/shifts');
  const { data: descriptors = [], refresh: refreshFaces } = useFastQuery<FaceDescriptorItem[]>(
    'face:descriptors',
    '/api/face/descriptors'
  );
  const { data: dashboard, refresh: refreshDash } = useFastQuery<DashboardData>(
    'dashboard:today',
    '/api/dashboard'
  );
  const { data: settings } = useFastQuery<AppSettings>('settings:api', '/api/settings');

  const todayIso = useMemo(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }, []);

  const { data: todayAttendance = [], refresh: refreshTodayAtt } = useFastQuery<AttendanceRecord[]>(
    `att:today-terminal:${todayIso}`,
    `/api/attendance?date=${todayIso}&limit=500`
  );

  const todayMap = useMemo(() => {
    const m = new Map<number, AttendanceRecord>();
    for (const r of todayAttendance) m.set(r.employee_id, r);
    return m;
  }, [todayAttendance]);

  const openShiftMap = useMemo(() => {
    const m = new Map<number, { employee_id: number; date: string; clock_in: string; elapsed_minutes: number }>();
    for (const s of dashboard?.openShifts || []) {
      m.set(s.employee_id, s);
    }
    return m;
  }, [dashboard?.openShifts]);

  const overdueLockMap = useMemo(() => {
    const m = new Map<number, { employee_id: number; date: string; clock_in: string; elapsed_minutes: number }>();
    for (const lock of dashboard?.overdueLocks || []) {
      m.set(lock.employee_id, lock);
    }
    return m;
  }, [dashboard?.overdueLocks]);

  const adminDescriptors = useMemo(
    () => descriptors.filter((d) => d.is_terminal_admin),
    [descriptors]
  );

  // Clock + Challenge Countdown
  useEffect(() => {
    const t = setInterval(() => {
      setNow(new Date());
      setPendingChallenge((cur) => {
        if (!cur) {
          setChallengeRemainingSec(0);
          return null;
        }
        const rem = Math.ceil((cur.expiresAt - Date.now()) / 1000);
        if (rem <= 0) {
          setChallengeRemainingSec(0);
          poseStreakRef.current = 0;
          return null;
        }
        setChallengeRemainingSec(rem);
        return cur;
      });
    }, 500);
    return () => clearInterval(t);
  }, []);

  const showResult = (banner: FeedbackBanner) => {
    setFeedback(banner);
    if (soundOn && !banner.infoOnly && !banner.motivation) {
      playChime(banner.ok ? 'success' : 'error');
    }
    setTimeout(() => {
      setFeedback((prev) => (prev === banner ? null : prev));
    }, banner.motivation ? 7500 : 3800);
  };

  const submitAutoClock = async (opts: {
    nik: string;
    selfie_in: string | null;
    face_confidence: number;
  }) => {
    if (submitting) return;
    setSubmitting(true);
    try {
      const res = await fetch('/api/attendance/clock', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nik: opts.nik,
          method: 'TERMINAL_FACE',
          selfie_in: opts.selfie_in,
          face_confidence: opts.face_confidence,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showResult({
          ok: false,
          title: data.overdueLock
            ? 'Akses Terkunci (>20 Jam)'
            : data.locked
              ? 'Durasi Kerja Belum Tercapai'
              : 'Informasi Absensi',
          subtitle: data.error || 'Tidak dapat mencatat absensi',
          photo: opts.selfie_in,
        });
        if (data.overdueLock) {
          const empMatched = employees.find((e) => e.nik === opts.nik);
          const firstName = empMatched?.name?.split(' ')[0] || '';
          const honorific = empMatched?.gender === 'P' ? 'Teh' : 'Kang';
          lastOverdueNotifiedRef.current[opts.nik] = Date.now();
          if (soundOn) {
            void speakTerminalVoice({
              employeeId: empMatched?.id,
              nik: opts.nik,
              name: empMatched?.name,
              gender: empMatched?.gender || 'L',
              actionType: 'locked_20h',
              fallbackText: `Punten ${honorific} ${firstName}, akses absen terkunci lebih dari 20 jam belum absen pulang. Silakan konfirmasi ke Admin atau HR dulu.`,
            });
          }
          void refreshDash();
        }
      } else {
        const rec: AttendanceRecord | undefined = data.record;
        const firstName = rec?.name?.split(' ')[0] || '';
        const honorific =
          employees.find((e) => e.nik === rec?.nik)?.gender === 'P' ? 'Mbak' : 'Mas';
        const spokenMotivation =
          data.motivation ||
          'Tetap semangat bekerja dan berikan yang terbaik hari ini!';

        // Prevent "Anda sudah absen hari ini" from firing right after clocking in
        if (rec?.nik) {
          lastAutoClockRef.current[rec.nik] = Date.now();
          lastAlreadyNotifiedRef.current[rec.nik] = Date.now() + 12000;
        }

        const isLate = data.action === 'IN' && data.punctualityTier === 'LATE';
        showResult({
          ok: true,
          isWarning: isLate,
          title:
            data.action === 'IN'
              ? isLate
                ? 'Terlambat — Masuk Tercatat'
                : 'Absen Masuk Berhasil'
              : 'Absen Pulang Berhasil',
          subtitle: data.message,
          motivation: spokenMotivation,
          employeeName: rec?.name,
          nik: rec?.nik,
          time: data.action === 'IN' ? rec?.clock_in || '' : rec?.clock_out || '',
          photo: opts.selfie_in,
        });

        if (soundOn) {
          const empMatched = employees.find((e) => e.nik === rec?.nik);
          const actionType =
            data.action === 'IN'
              ? isLate
                ? 'ack_in_late'
                : data.punctualityTier === 'EARLY'
                  ? 'ack_in_early'
                  : 'ack_in_ontime'
              : 'ack_out';
          const actionSpoken =
            data.action === 'IN'
              ? isLate
                ? `Absen masuk tercatat terlambat`
                : 'Absen masuk berhasil'
              : 'Absen pulang berhasil';
          void speakTerminalVoice({
            employeeId: empMatched?.id,
            nik: rec?.nik,
            name: rec?.name,
            gender: empMatched?.gender || (honorific === 'Mbak' ? 'P' : 'L'),
            actionType,
            fallbackText: `${actionSpoken}, ${honorific} ${firstName}. ${spokenMotivation}`,
          });
        }

        void refreshDash();
        void refreshTodayAtt();
      }
    } finally {
      setSubmitting(false);
    }
  };

  // Load Face Models + HandLandmarker + Webcam once
  useEffect(() => {
    let cancelled = false;
    async function initHardware() {
      try {
        await loadFaceModels();
        if (!cancelled) setModelsReady(true);
      } catch {
        if (!cancelled) setFaceHint('Model wajah gagal dimuat (periksa koneksi)');
      }

      try {
        await loadHandLandmarker();
        if (!cancelled) setHandReady(true);
      } catch {
        if (!cancelled) setHandReady(false);
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
        setCamActive(true);
      } catch {
        setCamActive(false);
        setCamError('Kamera wajib aktif pada Terminal untuk verifikasi wajah & gestur.');
      }
    }

    void initHardware();
    return () => {
      cancelled = true;
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
    };
  }, []);

  // Attach shared webcam stream to modal preview when modal opens
  useEffect(() => {
    if (adminGateOpen && streamRef.current && modalVideoRef.current) {
      modalVideoRef.current.srcObject = streamRef.current;
      void modalVideoRef.current.play().catch(() => undefined);
    }
  }, [adminGateOpen, verifiedAdmin, enrollTab]);

  // Main Detection Loop:
  // 1) Admin Registration Modal open & verified -> PAUSED
  // 2) Admin Gate open & unverified -> Admin face check on modalVideoRef
  // 3) pendingChallenge active -> Hand gesture detection (THUMBS_UP for Mas / TWO_FINGERS for Mbak)
  // 4) Normal scan -> Face match -> trigger pendingChallenge + Voice Greeting!
  useEffect(() => {
    if (!camActive || !modelsReady) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let cancelled = false;

    const isRegistrationFormOpen = adminGateOpen && Boolean(verifiedAdmin);
    if (isRegistrationFormOpen) {
      if (overlayRef.current) {
        const ctx = overlayRef.current.getContext('2d');
        ctx?.clearRect(0, 0, overlayRef.current.width, overlayRef.current.height);
      }
      return;
    }

    const verifyingAdmin = adminGateOpen && !verifiedAdmin;

    const loop = async () => {
      if (cancelled) return;
      const v = verifyingAdmin ? modalVideoRef.current : videoRef.current;
      const c = verifyingAdmin ? modalOverlayRef.current : overlayRef.current;

      if (v && c && v.readyState === v.HAVE_ENOUGH_DATA) {
        c.width = v.videoWidth;
        c.height = v.videoHeight;
        const ctx = c.getContext('2d');
        if (ctx) {
          ctx.clearRect(0, 0, c.width, c.height);

          if (!verifyingAdmin && Date.now() < resumePausedUntil) {
            setFaceHint('Menyiapkan kembali pemindaian...');
          } else if (!verifyingAdmin && pendingChallenge) {
            // STEP 2: VERIFY HAND GESTURE FOR MATCHED EMPLOYEE
            if (handReady) {
              const { pose } = detectHandPoseFromVideo(v);
              setDetectedPoseLabel(pose);

              if (pose === pendingChallenge.requiredPose) {
                poseStreakRef.current += 1;
                if (poseStreakRef.current >= 2 && !submitting) {
                  const target = pendingChallenge;
                  const freshSnap = captureSquareThumbnail(v, 200) || target.thumb;
                  lastAutoClockRef.current[target.employee.nik] = Date.now();
                  poseStreakRef.current = 0;
                  setPendingChallenge(null);
                  setDetectedPoseLabel('NONE');
                  void submitAutoClock({
                    nik: target.employee.nik,
                    selfie_in: freshSnap,
                    face_confidence: target.confidencePct,
                  });
                }
              } else {
                poseStreakRef.current = 0;
              }
            }
          } else {
            // STEP 1: FACE IDENTIFICATION (Front-most person)
            try {
              const det = await detectAndExtractFace(v);
              if (det && !cancelled) {
                const pool = verifyingAdmin ? adminDescriptors : descriptors;
                const match = matchFaceDescriptor(det.descriptor, pool);

                const multiNote =
                  det.totalFaces > 1 ? ` • Orang paling depan (1/${det.totalFaces})` : '';

                if (verifyingAdmin) {
                  if (match) {
                    setVerifiedAdmin(match.employee);
                    setAdminGateStatus(
                      `Terverifikasi: ${match.employee.name} (${match.confidencePct}%)`
                    );
                    if (soundOn) playChime('success');
                  } else {
                    setAdminGateStatus(
                      adminDescriptors.length === 0
                        ? 'Belum ada Admin Terminal yang mendaftarkan wajah di Portal HR.'
                        : `Wajah tidak memiliki hak akses Admin Terminal${multiNote}`
                    );
                  }
                } else {
                  if (match) {
                    const todayRec = todayMap.get(match.employee.id);
                    const openRec = openShiftMap.get(match.employee.id);
                    const nowDate = new Date();
                    const lockToShift = settings?.lock_checkout_to_shift !== 'false';
                    const minGap = Math.max(0, Number(settings?.min_scan_gap_minutes ?? 30));
                    const activeOpen =
                      openRec ||
                      (todayRec?.clock_in && !todayRec.clock_out
                        ? { date: todayRec.date, clock_in: todayRec.clock_in }
                        : null);
                    const refWeekday = activeOpen
                      ? new Date(`${activeOpen.date}T00:00:00`).getDay()
                      : nowDate.getDay();
                    const todayRule =
                      match.employee.rules?.find((r) => r.days.includes(refWeekday)) ||
                      match.employee.rules?.[0];
                    const isFlex = Boolean(todayRule ? todayRule.is_flexible : match.employee.is_flexible);
                    const reqWorkMins = Math.max(
                      30,
                      Number(todayRule?.duration_minutes ?? match.employee.required_work_minutes ?? 480)
                    );
                    const empStartTime = todayRule?.start_time || match.employee.start_time || '08:30';
                    const empEndTime = todayRule?.end_time || match.employee.end_time || '17:30';
                    const toMins = (hhmm: string) => {
                      const [h, m] = hhmm.split(':').map(Number);
                      return h * 60 + m;
                    };

                    // Check >20h overdue lock IMMEDIATELY before asking gesture challenge
                    const overdueRec = overdueLockMap.get(match.employee.id);
                    // Skip gesture challenge if locked >20h, already completed today, OR shift checkout/duration hasn't arrived
                    let skipText: string | null = null;
                    if (overdueRec) {
                      const hrs = Math.max(20, Math.floor(overdueRec.elapsed_minutes / 60));
                      skipText = `${match.employee.name} — Akses terkunci (>20 jam belum absen pulang). Konfirmasi Admin!`;
                      const lastLockTs = lastOverdueNotifiedRef.current[match.employee.nik] || 0;
                      if (Date.now() - lastLockTs > 15000 && !submitting) {
                        lastOverdueNotifiedRef.current[match.employee.nik] = Date.now();
                        const firstName = match.employee.name.split(' ')[0];
                        const honorific = match.employee.gender === 'P' ? 'Teh' : 'Kang';
                        const lockMsg = `Belum absen pulang sejak ${overdueRec.date} pukul ${overdueRec.clock_in.slice(0, 5)} (${hrs} jam lalu). Silakan konfirmasi ke Admin/HR.`;
                        showResult({
                          ok: false,
                          title: 'Akses Terkunci (>20 Jam)',
                          subtitle: lockMsg,
                          employeeName: match.employee.name,
                          nik: match.employee.nik,
                          photo: match.employee.face_photo || captureSquareThumbnail(v, 200),
                        });
                        if (soundOn) {
                          void speakTerminalVoice({
                            employeeId: match.employee.id,
                            nik: match.employee.nik,
                            name: match.employee.name,
                            gender: match.employee.gender,
                            actionType: 'locked_20h',
                            fallbackText: `Punten ${honorific} ${firstName}, akses absen terkunci karena belum absen pulang lebih dari 20 jam. Silakan konfirmasi ke Admin dulu ya.`,
                          });
                        }
                      }
                    } else if (match.employee.today_is_off && !activeOpen) {
                      skipText = `${match.employee.name} — Jadwal OFF / Libur hari ini`;
                    } else if (todayRec?.clock_in && todayRec?.clock_out && !openRec) {
                      skipText = `${match.employee.name} — Sudah absen hari ini`;
                    } else if (activeOpen) {
                      const inMs = Date.parse(`${activeOpen.date}T${activeOpen.clock_in.slice(0, 8)}`);
                      const elapsed = Number.isNaN(inMs)
                        ? 0
                        : Math.max(0, Math.floor((Date.now() - inMs) / 60000));
                      const inMins = toMins(activeOpen.clock_in.slice(0, 5));
                      const shiftStartMins = toMins(empStartTime);
                      const shiftEndMins = toMins(empEndTime);
                      const crossesMidnight = shiftEndMins <= shiftStartMins;
                      const openMidnightMs = Date.parse(`${activeOpen.date}T00:00:00`);
                      const shiftEndMs = openMidnightMs + (shiftEndMins + (crossesMidnight ? 1440 : 0)) * 60000;

                      if (elapsed < minGap) {
                        skipText = `${match.employee.name} — Sudah masuk (${activeOpen.clock_in.slice(0, 5)})`;
                      } else if (lockToShift && isFlex && elapsed < reqWorkMins) {
                        const outM = (inMins + reqWorkMins) % 1440;
                        const outHHMM = `${String(Math.floor(outM / 60)).padStart(2, '0')}:${String(outM % 60).padStart(2, '0')}`;
                        skipText = `${match.employee.name} — Masuk ${activeOpen.clock_in.slice(0, 5)} • Pulang ${outHHMM}`;
                      } else if (lockToShift && !isFlex && (elapsed < reqWorkMins || (!Number.isNaN(shiftEndMs) && Date.now() < shiftEndMs))) {
                        skipText = `${match.employee.name} — Sudah absen masuk (${activeOpen.clock_in.slice(0, 5)})`;
                      }
                    }

                    if (skipText) {
                      setFaceHint(`${skipText}${multiNote}`);
                    } else {
                      const lastTs = lastAutoClockRef.current[match.employee.nik] || 0;
                      if (Date.now() - lastTs > 12000 && !submitting) {
                        const requiredPose =
                          match.employee.gender === 'P' ? 'TWO_FINGERS' : 'THUMBS_UP';
                        const firstName = match.employee.name.split(' ')[0];
                        const thumb = captureSquareThumbnail(v, 200);

                        poseStreakRef.current = 0;
                        setDetectedPoseLabel('NONE');
                        setChallengeRemainingSec(15);
                        setPendingChallenge({
                          employee: match.employee,
                          confidencePct: match.confidencePct,
                          thumb,
                          requiredPose,
                          expiresAt: Date.now() + 15000,
                        });

                        if (soundOn) {
                          const voiceText =
                            match.employee.gender === 'P'
                              ? `Halo Teh ${firstName}, dua ramona atuh`
                              : `Halo Kang ${firstName}, jempolna atuh`;
                          void speakTerminalVoice({
                            employeeId: match.employee.id,
                            nik: match.employee.nik,
                            name: match.employee.name,
                            gender: match.employee.gender,
                            actionType: 'greeting',
                            fallbackText: voiceText,
                          });
                        }
                      } else {
                        setFaceHint(
                          `${match.employee.name} (${match.confidencePct}% cocok) — baru saja tercatat${multiNote}`
                        );
                      }
                    }
                  } else {
                    setFaceHint(`Wajah terdeteksi — belum terdaftar${multiNote}`);
                  }
                }
              } else if (!verifyingAdmin) {
                setFaceHint(
                  descriptors.length > 0
                    ? 'Arahkan wajah ke kamera'
                    : 'Belum ada wajah terdaftar'
                );
              }
            } catch {
              // ignore frame error
            }
          }
        }
      }
      if (!cancelled) {
        timer = setTimeout(loop, pendingChallenge ? 130 : 300);
      }
    };

    timer = setTimeout(loop, 180);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [
    camActive,
    modelsReady,
    handReady,
    adminGateOpen,
    verifiedAdmin,
    pendingChallenge,
    descriptors,
    adminDescriptors,
    todayMap,
    settings,
    resumePausedUntil,
    submitting,
    soundOn,
  ]);

  const closeRegistrationModal = () => {
    setAdminGateOpen(false);
    setVerifiedAdmin(null);
    setResumePausedUntil(Date.now() + 2500);
  };

  const handleCreateEmployeeInTerminal = async (e: React.FormEvent) => {
    e.preventDefault();
    setEnrollBusy(true);
    setEnrollError(false);
    setEnrollStatus('');
    try {
      const res = await fetch('/api/employees', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...newEmpForm,
          adminVerifierId: verifiedAdmin?.id,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setEnrollError(true);
        setEnrollStatus(data.error || 'Gagal menyimpan data karyawan');
        return;
      }
      await refreshEmps();
      setEnrollTargetId(Number(data.id));
      setEnrollTab('existing');
      setNewEmpForm({
        nik: '',
        name: '',
        email: '',
        department: 'Teknologi & Sistem',
        role: '',
        gender: 'L',
        shift_id: 1,
      });
      setEnrollStatus(
        'Data karyawan tersimpan! Posisikan karyawan paling depan di kamera lalu klik Daftarkan Wajah.'
      );
    } finally {
      setEnrollBusy(false);
    }
  };

  const handleEnrollEmployeeLiveCam = async () => {
    const v = modalVideoRef.current || videoRef.current;
    if (!v || !modelsReady || enrollBusy) return;
    setEnrollBusy(true);
    setEnrollError(false);
    setEnrollStatus('Memindai wajah paling depan dari kamera...');
    try {
      const det = await detectAndExtractFace(v);
      if (!det) {
        setEnrollError(true);
        setEnrollStatus('Wajah karyawan tidak terdeteksi jelas di kamera. Coba hadap lurus.');
        return;
      }

      const others = descriptors.filter((d) => d.id !== enrollTargetId);
      const dup = matchFaceDescriptor(det.descriptor, others);
      if (dup) {
        setEnrollError(true);
        setEnrollStatus(
          `Ditolak! Wajah ini sudah terdaftar atas nama ${dup.employee.name} (${dup.employee.nik}) [${dup.confidencePct}% cocok].`
        );
        if (soundOn) playChime('error');
        return;
      }

      const thumb = captureSquareThumbnail(v, 200);
      const res = await fetch(`/api/employees/${enrollTargetId}/face`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          descriptor: det.descriptor,
          photo: thumb,
          adminVerifierId: verifiedAdmin?.id,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setEnrollError(true);
        setEnrollStatus(data.error || 'Gagal mendaftarkan wajah.');
        if (soundOn) playChime('error');
        return;
      }
      await refreshFaces();
      await refreshEmps();
      const emp = employees.find((e) => e.id === enrollTargetId);
      setEnrollError(false);
      setEnrollStatus(
        `Wajah ${emp?.name || 'karyawan'} berhasil didaftarkan!${
          det.totalFaces > 1 ? ' (Mengambil wajah paling depan)' : ''
        }`
      );
      if (soundOn) playChime('success');
    } finally {
      setEnrollBusy(false);
    }
  };

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      void document.documentElement.requestFullscreen().then(() => setIsFullscreen(true));
    } else {
      void document.exitFullscreen().then(() => setIsFullscreen(false));
    }
  };

  const [kioskPaired, setKioskPaired] = useState<boolean>(false);
  const [checkingPair, setCheckingPair] = useState<boolean>(true);
  const [pairedTerminal, setPairedTerminal] = useState<{ terminal_code: string; name: string } | null>(null);
  const [pairTermCode, setPairTermCode] = useState('');
  const [pairActCode, setPairActCode] = useState('');
  const [pairError, setPairError] = useState('');
  const [pairBusy, setPairBusy] = useState(false);
  const [qrSession, setQrSession] = useState<{
    sessionCode: string;
    secret: string;
    pairUrl: string;
    expiresInSec: number;
  } | null>(null);
  const [qrLoading, setQrLoading] = useState(false);

  const createQrSession = async () => {
    setQrLoading(true);
    try {
      const res = await fetch('/api/kiosk/pair-session', { method: 'POST' });
      if (res.ok) {
        const d = await res.json();
        setQrSession({
          sessionCode: d.sessionCode,
          secret: d.secret,
          pairUrl: d.pairUrl,
          expiresInSec: d.expiresInSec || 300,
        });
      }
    } catch {
      // ignore
    } finally {
      setQrLoading(false);
    }
  };

  useEffect(() => {
    if (checkingPair || kioskPaired) return;
    if (!qrSession) {
      void createQrSession();
      return;
    }
    let active = true;
    const poll = setInterval(async () => {
      if (!active) return;
      try {
        const res = await fetch(
          `/api/kiosk/pair-session/${encodeURIComponent(qrSession.sessionCode)}/poll?secret=${encodeURIComponent(qrSession.secret)}`
        );
        if (!res.ok) return;
        const d = await res.json();
        if (!active) return;
        if (d.status === 'approved' && d.kioskKey) {
          setKioskKey(d.kioskKey);
          if (d.terminal) setPairedTerminal(d.terminal);
          setKioskPaired(true);
          void refreshEmps();
          void refreshFaces();
          void refreshDash();
          void refreshTodayAtt();
        } else if (d.status === 'expired') {
          void createQrSession();
        } else if (typeof d.expiresInSec === 'number') {
          setQrSession((cur) => (cur ? { ...cur, expiresInSec: d.expiresInSec } : cur));
        }
      } catch {
        // ignore transient errors
      }
    }, 2000);
    return () => {
      active = false;
      clearInterval(poll);
    };
  }, [checkingPair, kioskPaired, qrSession?.sessionCode, qrSession?.secret]);

  useEffect(() => {
    let active = true;
    void (async () => {
      await hydrateKioskKeyFromIdb();
      const hasKey = Boolean(getKioskKey());
      if (!hasKey && !getAuthToken()) {
        if (active) {
          setKioskPaired(false);
          setCheckingPair(false);
        }
        return;
      }
      try {
        const res = await fetch('/api/kiosk/verify');
        const data = await res.json().catch(() => ({}));
        if (!active) return;
        if (res.ok && data.ok) {
          setKioskPaired(true);
          if (data.terminal) setPairedTerminal(data.terminal);
        } else if (getAuthToken() && !kioskLocked) {
          setKioskPaired(true);
        } else {
          setKioskKey(null);
          setKioskPaired(false);
        }
      } catch {
        if (active) setKioskPaired(hasKey);
      } finally {
        if (active) setCheckingPair(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [kioskLocked]);

  const handlePairKiosk = async (e: React.FormEvent) => {
    e.preventDefault();
    setPairBusy(true);
    setPairError('');
    try {
      const res = await fetch('/api/kiosk/pair', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          terminalCode: pairTermCode.trim().toUpperCase(),
          activationCode: pairActCode.trim().toUpperCase(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setPairError(data.error || 'Verifikasi terminal gagal.');
      } else {
        setKioskKey(data.kioskKey);
        if (data.terminal) setPairedTerminal(data.terminal);
        setKioskPaired(true);
        void refreshEmps();
        void refreshFaces();
        void refreshDash();
        void refreshTodayAtt();
      }
    } catch {
      setPairError('Gagal terhubung ke server.');
    } finally {
      setPairBusy(false);
    }
  };

  if (checkingPair) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F8FAFC] text-xs font-semibold text-slate-500">
        <Loader2 className="mr-2 h-4 w-4 animate-spin text-blue-600" />
        Memverifikasi perangkat terminal...
      </div>
    );
  }

  if (!kioskPaired) {
    const mins = Math.floor((qrSession?.expiresInSec || 0) / 60);
    const secs = String((qrSession?.expiresInSec || 0) % 60).padStart(2, '0');
    const prettyCode = qrSession?.sessionCode
      ? `${qrSession.sessionCode.slice(0, 4)}-${qrSession.sessionCode.slice(4)}`
      : '----';
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0F172A] p-4 text-white">
        <motion.div
          initial={{ opacity: 0, scale: 0.96, y: 12 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          className="w-full max-w-sm space-y-5 rounded-3xl border border-white/10 bg-white/[0.06] p-7 text-center shadow-2xl backdrop-blur-md"
        >
          <div className="inline-flex items-center gap-1.5 rounded-full bg-blue-500/20 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-blue-300">
            <Smartphone className="h-3.5 w-3.5" />
            Hubungkan Terminal
          </div>

          <div className="mx-auto flex h-56 w-56 items-center justify-center rounded-3xl bg-white p-4 shadow-xl">
            {qrSession?.pairUrl ? (
              <QRCodeSVG value={qrSession.pairUrl} size={196} level="M" />
            ) : (
              <Loader2 className="h-7 w-7 animate-spin text-blue-600" />
            )}
          </div>

          <div className="space-y-1.5">
            <div className="text-[11px] font-semibold text-slate-400">
              Scan QR atau ketik kode ini di Portal HR
            </div>
            <div className="font-mono text-3xl font-black tracking-[0.18em] text-white">
              {prettyCode}
            </div>
          </div>

          <div className="flex items-center justify-center gap-2 pt-1">
            {qrSession && (
              <span className="inline-flex items-center gap-1 rounded-xl bg-white/10 px-3 py-1.5 font-mono text-xs font-bold text-slate-200">
                <QrCode className="h-3.5 w-3.5 text-blue-400" />
                {mins}:{secs}
              </span>
            )}
            <motion.button
              whileTap={{ scale: 0.94 }}
              type="button"
              onClick={() => void createQrSession()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 px-3.5 py-1.5 text-xs font-bold text-white transition hover:bg-white/20"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${qrLoading ? 'animate-spin text-blue-400' : ''}`} />
              QR Baru
            </motion.button>
          </div>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-[#F8FAFC] text-[#1C1917] lg:h-dvh lg:overflow-hidden">
      {/* Header */}
      <header className="shrink-0 border-b border-[#E2E8F0] bg-white px-4 py-2.5 sm:px-6">
        <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            {!kioskLocked && (
              <>
                <button
                  onClick={onSwitchToPortal}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-1.5 text-xs font-semibold text-[#0F172A] hover:bg-[#E2E8F0]"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Portal HR
                </button>
                <div className="h-5 w-px bg-[#E2E8F0]" />
              </>
            )}
            <BrandMark className="h-8 w-8" />
            <div>
              <h1 className="text-sm font-extrabold text-[#0F172A]">Terminal Absensi</h1>
              <p className="text-[11px] text-[#78716C]">
                {settings?.office_name || 'Graha PKG'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => {
                setPendingChallenge(null);
                setVerifiedAdmin(null);
                setEnrollStatus('');
                setEnrollError(false);
                setAdminGateStatus(
                  adminDescriptors.length === 0
                    ? 'Belum ada Admin Terminal yang mendaftarkan wajah di Portal HR.'
                    : 'Arahkan wajah Admin Terminal paling depan ke kamera untuk verifikasi.'
                );
                setAdminGateOpen(true);
              }}
              title="Registrasi Wajah (Admin)"
              aria-label="Registrasi Wajah (Admin)"
              className="rounded-xl bg-[#0F172A] p-2 text-[#2563EB] transition hover:bg-[#1E293B]"
            >
              <UserPlus className="h-4 w-4" />
            </button>

            <button
              onClick={() => setSoundOn((s) => !s)}
              className="rounded-xl border border-[#E2E8F0] bg-white p-2 text-[#57534E] hover:bg-[#F8FAFC]"
              title={soundOn ? 'Matikan suara sapaan' : 'Aktifkan suara sapaan'}
            >
              {soundOn ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
            </button>
            <button
              onClick={toggleFullscreen}
              className="rounded-xl border border-[#E2E8F0] bg-white p-2 text-[#57534E] hover:bg-[#F8FAFC]"
            >
              {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </header>

      {/* Main Kiosk Split */}
      <div className="mx-auto grid w-full max-w-[1440px] flex-1 grid-cols-1 gap-4 p-3 sm:p-4 lg:min-h-0 lg:grid-cols-12">
        <div className="flex flex-col rounded-3xl border border-[#E2E8F0] bg-white p-3.5 sm:p-4 lg:col-span-8 lg:min-h-0">
          <div className="mb-2.5 flex shrink-0 flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-bold text-[#0F172A]">Absensi Wajah</h2>
            {adminGateOpen ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-3 py-1 text-[11px] font-semibold text-amber-800 ring-1 ring-amber-200">
                <PauseCircle className="h-3.5 w-3.5" />
                Dijeda
              </span>
            ) : (
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-semibold ${
                  sseConnected
                    ? 'bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200'
                    : 'bg-amber-50 text-amber-800'
                }`}
              >
                <span className="h-1.5 w-1.5 rounded-full bg-current" />
                Siap
              </span>
            )}
          </div>

          <div className="relative flex min-h-[320px] flex-1 w-full items-center justify-center overflow-hidden rounded-2xl bg-[#0F172A] lg:min-h-0">
            <video
              ref={videoRef}
              playsInline
              muted
              className={`h-full w-full -scale-x-100 object-cover ${
                camActive ? 'block' : 'hidden'
              }`}
            />
            <canvas
              ref={overlayRef}
              className="pointer-events-none absolute inset-0 h-full w-full object-cover"
            />

            {!camActive && (
              <div className="p-6 text-center text-white/80">
                <Camera className="mx-auto h-10 w-10 text-[#2563EB]" />
                <p className="mt-2 text-xs">{camError || 'Mengaktifkan kamera terminal...'}</p>
              </div>
            )}

            {/* UNIFIED TOP CAPSULE: POSE CHALLENGE & ATTENDANCE FEEDBACK IN SAME LOCATION */}
            <div className="pointer-events-none absolute inset-x-4 top-3 z-20 flex justify-center">
              <AnimatePresence mode="wait">
                {pendingChallenge && !adminGateOpen ? (
                  <motion.div
                    key={`challenge-${pendingChallenge.employee.id}`}
                    initial={{ opacity: 0, y: -10, scale: 0.96 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: -10, scale: 0.96 }}
                    transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                    className="pointer-events-auto w-auto max-w-[380px] rounded-2xl border border-white/15 bg-[#0F172A]/90 p-2 text-white shadow-[0_14px_40px_-10px_rgba(15,23,42,0.65)] backdrop-blur-xl"
                  >
                    <div className="flex items-center justify-between gap-3 px-1">
                      <div className="flex min-w-0 items-center gap-2.5">
                        {pendingChallenge.employee.face_photo || pendingChallenge.thumb ? (
                          <img
                            src={pendingChallenge.employee.face_photo || pendingChallenge.thumb || ''}
                            alt={pendingChallenge.employee.name}
                            className="h-8 w-8 shrink-0 rounded-full object-cover ring-1 ring-white/25"
                          />
                        ) : (
                          <div
                            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white ring-1 ring-white/20"
                            style={{ backgroundColor: pendingChallenge.employee.avatar_color }}
                          >
                            {getInitials(pendingChallenge.employee.name)}
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="truncate text-xs font-bold leading-tight text-white">
                            {pendingChallenge.employee.name}
                          </div>
                          <div className="font-mono-num text-[10px] leading-tight text-white/60">
                            {pendingChallenge.employee.nik}
                          </div>
                        </div>
                      </div>

                      <button
                        onClick={() => {
                          setPendingChallenge(null);
                          poseStreakRef.current = 0;
                        }}
                        className="shrink-0 rounded-full bg-white/10 px-2.5 py-1 text-[10px] font-semibold text-white/80 transition hover:bg-white/20"
                      >
                        Batal {challengeRemainingSec}d
                      </button>
                    </div>

                    <div className="mt-2 flex items-center justify-between gap-3 rounded-xl bg-gradient-to-r from-[#2563EB] to-[#1D4ED8] px-3 py-1.5 text-white shadow-inner">
                      <div className="flex min-w-0 items-center gap-2">
                        {pendingChallenge.requiredPose === 'THUMBS_UP' ? (
                          <ThumbsUp className="h-3.5 w-3.5 shrink-0" />
                        ) : (
                          <Hand className="h-3.5 w-3.5 shrink-0" />
                        )}
                        <span className="truncate text-[11px] font-bold tracking-tight">
                          {pendingChallenge.employee.gender === 'P'
                            ? `Mbak ${pendingChallenge.employee.name.split(' ')[0]}, angkat 2 jari (✌️)`
                            : `Mas ${pendingChallenge.employee.name.split(' ')[0]}, pose jempol (👍)`}
                        </span>
                      </div>
                      <span className="shrink-0 rounded-full bg-black/20 px-2 py-0.5 text-[10px] font-medium text-white/95">
                        {handReady
                          ? detectedPoseLabel === 'TWO_FINGERS'
                            ? '2 Jari'
                            : detectedPoseLabel === 'THUMBS_UP'
                              ? 'Jempol'
                              : 'Menunggu'
                          : 'Memuat'}
                      </span>
                    </div>
                  </motion.div>
                ) : feedback ? (
                  <motion.div
                    key={`feedback-${feedback.title}-${feedback.time ?? ''}`}
                    initial={{ opacity: 0, y: -10, scale: 0.96 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: -10, scale: 0.96 }}
                    transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                    className="pointer-events-auto w-auto max-w-[400px] rounded-2xl border border-white/15 bg-[#0F172A]/92 p-2.5 text-white shadow-[0_14px_40px_-10px_rgba(15,23,42,0.65)] backdrop-blur-xl"
                  >
                    <div className="flex items-center gap-2.5">
                      {feedback.photo ? (
                        <img
                          src={feedback.photo}
                          alt="Snapshot"
                          className={`h-9 w-9 shrink-0 rounded-full object-cover ring-2 ${
                            !feedback.ok
                              ? 'ring-rose-400'
                              : feedback.isWarning
                                ? 'ring-amber-400'
                                : 'ring-emerald-400'
                          }`}
                        />
                      ) : (
                        <div
                          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${
                            !feedback.ok
                              ? 'bg-rose-500/20 text-rose-300'
                              : feedback.isWarning
                                ? 'bg-amber-500/20 text-amber-300'
                                : 'bg-emerald-500/20 text-emerald-300'
                          }`}
                        >
                          {feedback.ok ? (
                            <CheckCircle2 className="h-4 w-4" />
                          ) : (
                            <XCircle className="h-4 w-4" />
                          )}
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span
                            className={`text-xs font-bold leading-tight ${
                              !feedback.ok
                                ? 'text-rose-300'
                                : feedback.isWarning
                                  ? 'text-amber-300'
                                  : 'text-emerald-300'
                            }`}
                          >
                            {feedback.title}
                          </span>
                          {feedback.time && (
                            <span className="font-mono-num rounded-full bg-white/12 px-2 py-0.5 text-[10px] font-bold text-white">
                              {feedback.time}
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 truncate text-[11px] text-white/80">
                          {feedback.employeeName
                            ? `${feedback.employeeName} • ${feedback.nik}`
                            : feedback.subtitle}
                        </div>
                      </div>
                    </div>

                    {feedback.motivation && (
                      <div
                        className={`mt-2 rounded-xl px-3 py-1.5 text-[11px] font-medium leading-relaxed ring-1 ${
                          feedback.isWarning
                            ? 'bg-amber-500/18 text-amber-100 ring-amber-400/30'
                            : 'bg-emerald-500/15 text-emerald-100 ring-emerald-400/25'
                        }`}
                      >
                        “{feedback.motivation}”
                      </div>
                    )}
                  </motion.div>
                ) : null}
              </AnimatePresence>
            </div>

            <div className="pointer-events-none absolute inset-x-4 bottom-3 flex justify-center">
              <div className="inline-flex max-w-full items-center gap-2 rounded-full border border-white/12 bg-[#0F172A]/85 px-3.5 py-1.5 text-[11px] font-medium text-white/95 shadow-lg backdrop-blur-md">
                {adminGateOpen ? (
                  <PauseCircle className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                ) : !modelsReady ? (
                  <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[#2563EB]" />
                ) : (
                  <ScanFace className="h-3.5 w-3.5 shrink-0 text-[#2563EB]" />
                )}
                <span className="truncate">
                  {adminGateOpen
                    ? 'Mode registrasi aktif'
                    : pendingChallenge
                      ? `Menunggu pose ${
                          pendingChallenge.requiredPose === 'TWO_FINGERS' ? '2 jari' : 'jempol'
                        }`
                      : faceHint}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* RIGHT: Live Clock + Feed */}
        <div className="flex flex-col gap-4 lg:col-span-4 lg:min-h-0">
          <div className="shrink-0 rounded-3xl bg-[#0F172A] p-5 text-[#F8FAFC]">
            <span className="text-[11px] font-semibold uppercase tracking-widest text-[#2563EB]">
              Jam Server
            </span>
            <div className="font-mono-num mt-1.5 text-4xl font-bold tracking-tight text-white">
              {now.toLocaleTimeString('id-ID', { hour12: false })}
            </div>
            <p className="mt-1 text-xs text-white/70">
              {now.toLocaleDateString('id-ID', {
                weekday: 'long',
                day: 'numeric',
                month: 'long',
                year: 'numeric',
              })}
            </p>
            <div className="mt-3.5 flex items-center justify-between border-t border-white/10 pt-3 text-xs">
              <span className="text-white/70">Terdaftar</span>
              <span className="font-mono-num font-bold text-white">
                {descriptors.length} / {employees.length}
              </span>
            </div>
          </div>

          <div className="flex min-h-0 flex-1 flex-col rounded-3xl border border-[#E2E8F0] bg-white p-5">
            <div className="mb-3 flex shrink-0 items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0F172A]">
                <Clock className="h-3.5 w-3.5 text-[#2563EB]" />
                Riwayat Hari Ini
              </span>
              <span className="font-mono-num text-xs text-[#78716C]">
                {dashboard?.kpi.presentCount || 0} hadir
              </span>
            </div>

            <div className="min-h-0 flex-1 space-y-2 overflow-y-auto pr-1">
              {(dashboard?.recentFeed || []).slice(0, 8).map((rec) => {
                let durLabel = '-';
                if (rec.clock_out && rec.work_minutes > 0) {
                  durLabel = formatDurationMinutes(rec.work_minutes);
                } else if (rec.clock_in && !rec.clock_out) {
                  const [ih, im] = rec.clock_in.slice(0, 5).split(':').map(Number);
                  const liveMins = Math.max(0, now.getHours() * 60 + now.getMinutes() - (ih * 60 + im));
                  durLabel = formatDurationMinutes(liveMins);
                }
                return (
                  <div
                    key={`${rec.id}-${rec.clock_out || rec.clock_in}`}
                    className="rounded-2xl bg-[#F8FAFC] px-3.5 py-2.5 ring-1 ring-[#E2E8F0]"
                  >
                    <div className="flex items-center justify-between gap-2.5">
                      <div className="flex min-w-0 items-center gap-2.5">
                        {rec.selfie_in ? (
                          <img
                            src={rec.selfie_in}
                            alt={rec.name}
                            className="h-8 w-8 shrink-0 rounded-full object-cover"
                          />
                        ) : (
                          <div
                            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-white"
                            style={{ backgroundColor: rec.avatar_color || '#0F172A' }}
                          >
                            {getInitials(rec.name || 'K')}
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="truncate text-xs font-bold text-[#1C1917]">{rec.name}</div>
                          <div className="text-[10px] text-[#78716C]">
                            {rec.status} • {rec.face_confidence ? `Wajah ${rec.face_confidence}%` : rec.method_in}
                          </div>
                        </div>
                      </div>
                      <span className="font-mono-num shrink-0 rounded-lg bg-white px-2 py-0.5 text-[11px] font-bold text-[#2563EB] ring-1 ring-[#E2E8F0]">
                        {durLabel}
                      </span>
                    </div>

                    <div className="mt-2 grid grid-cols-2 gap-1.5 border-t border-[#E2E8F0] pt-1.5 text-[11px]">
                      <div className="flex items-center justify-between rounded-lg bg-white px-2 py-1">
                        <span className="text-[10px] text-[#78716C]">Masuk</span>
                        <span className="font-mono-num font-bold text-emerald-700">
                          {rec.clock_in ? rec.clock_in.slice(0, 5) : '--:--'}
                        </span>
                      </div>
                      <div className="flex items-center justify-between rounded-lg bg-white px-2 py-1">
                        <span className="text-[10px] text-[#78716C]">Keluar</span>
                        <span className="font-mono-num font-bold text-[#0F172A]">
                          {rec.clock_out ? rec.clock_out.slice(0, 5) : '--:--'}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* SPECIAL ADMIN FACE GATE & LIVE-ONLY FACE ENROLLMENT MODAL */}
      <AnimatePresence>
        {adminGateOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/55 p-4 backdrop-blur-xs"
          >
            <motion.div
              initial={{ scale: 0.96, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.96, opacity: 0 }}
              className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-3xl border border-[#E2E8F0] bg-white p-6 shadow-2xl"
            >
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-2.5">
                  <div
                    className={`flex h-10 w-10 items-center justify-center rounded-2xl ${
                      verifiedAdmin
                        ? 'bg-emerald-50 text-emerald-700'
                        : 'bg-[#F8FAFC] text-[#0F172A]'
                    }`}
                  >
                    {verifiedAdmin ? (
                      <Unlock className="h-5 w-5" />
                    ) : (
                      <ShieldCheck className="h-5 w-5 text-[#2563EB]" />
                    )}
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-[#0F172A]">
                      {verifiedAdmin
                        ? 'Registrasi Wajah Karyawan'
                        : 'Verifikasi Wajah Admin Terminal'}
                    </h3>
                    <p className="text-xs text-[#78716C]">
                      {verifiedAdmin
                        ? `Admin aktif: ${verifiedAdmin.name} • Vermuk absen dijeda`
                        : 'Vermuk absen dijeda. Hadapkan wajah Admin ke kamera.'}
                    </p>
                  </div>
                </div>
                <button
                  onClick={closeRegistrationModal}
                  className="rounded-xl p-1.5 text-[#78716C] hover:bg-[#F8FAFC]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {(!verifiedAdmin || enrollTab === 'existing') && (
                <div className="relative mt-4 flex aspect-[16/10] w-full items-center justify-center overflow-hidden rounded-2xl bg-[#0F172A]">
                  <video
                    ref={modalVideoRef}
                    playsInline
                    muted
                    className={`h-full w-full -scale-x-100 object-cover ${
                      camActive ? 'block' : 'hidden'
                    }`}
                  />
                  <canvas
                    ref={modalOverlayRef}
                    className="pointer-events-none absolute inset-0 h-full w-full object-cover"
                  />
                  {verifiedAdmin && (
                    <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                      <div className="h-36 w-28 rounded-[42%] border-2 border-dashed border-[#2563EB]" />
                    </div>
                  )}
                  {!camActive && (
                    <div className="p-4 text-center text-xs text-white/80">
                      {camError || 'Memuat kamera...'}
                    </div>
                  )}
                </div>
              )}

              {!verifiedAdmin ? (
                <div className="mt-4 space-y-3">
                  <div className="rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 text-xs text-[#57534E]">
                    <div className="flex items-center gap-2 font-bold text-[#0F172A]">
                      <ScanFace className="h-4 w-4 text-[#2563EB]" />
                      Status Verifikasi Langsung Kamera:
                    </div>
                    <p className="mt-1.5">{adminGateStatus}</p>
                    <p className="mt-2 text-[11px] text-[#78716C]">
                      Admin Terminal dengan wajah terdaftar: <b>{adminDescriptors.length} orang</b>
                    </p>
                  </div>

                  {adminDescriptors.length === 0 && (
                    <button
                      onClick={() => {
                        closeRegistrationModal();
                        onSwitchToPortal();
                      }}
                      className="w-full rounded-2xl bg-[#0F172A] py-3 text-xs font-bold text-white"
                    >
                      Buka Portal HR untuk Daftarkan Wajah Admin Pertama
                    </button>
                  )}
                </div>
              ) : (
                <div className="mt-4 space-y-4">
                  <div className="grid grid-cols-2 gap-1 rounded-2xl bg-[#F8FAFC] p-1">
                    <button
                      type="button"
                      onClick={() => {
                        setEnrollTab('existing');
                        setEnrollStatus('');
                        setEnrollError(false);
                      }}
                      className={`flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-bold transition ${
                        enrollTab === 'existing'
                          ? 'bg-[#0F172A] text-white'
                          : 'text-[#57534E]'
                      }`}
                    >
                      <Users className="h-3.5 w-3.5" />
                      Pilih Karyawan
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEnrollTab('new');
                        setEnrollStatus('');
                        setEnrollError(false);
                      }}
                      className={`flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-bold transition ${
                        enrollTab === 'new' ? 'bg-[#0F172A] text-white' : 'text-[#57534E]'
                      }`}
                    >
                      <UserPlus className="h-3.5 w-3.5" />
                      Isi Form Baru
                    </button>
                  </div>

                  {enrollTab === 'existing' ? (
                    <div className="space-y-3.5">
                      <div>
                        <label className="mb-1.5 block text-xs font-semibold text-[#57534E]">
                          Cari & Pilih Karyawan
                        </label>
                        <EmployeeSelect
                          employees={employees}
                          value={enrollTargetId}
                          onChange={(id) => {
                            setEnrollTargetId(id);
                            setEnrollStatus('');
                            setEnrollError(false);
                          }}
                        />
                      </div>

                      {enrollStatus && (
                        <div
                          className={`rounded-xl px-3.5 py-2.5 text-xs font-semibold ${
                            enrollError
                              ? 'border border-rose-200 bg-rose-50 text-rose-800'
                              : 'bg-[#F8FAFC] text-[#0F172A]'
                          }`}
                        >
                          {enrollStatus}
                        </div>
                      )}

                      <button
                        disabled={!camActive || !modelsReady || enrollBusy}
                        onClick={() => void handleEnrollEmployeeLiveCam()}
                        className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[#0F172A] py-3.5 text-xs font-bold text-white transition hover:bg-[#1E293B] disabled:opacity-40"
                      >
                        <Camera className="h-4 w-4 text-[#2563EB]" />
                        {enrollBusy
                          ? 'Memproses Wajah...'
                          : 'Daftarkan Wajah (Kamera Langsung)'}
                      </button>
                    </div>
                  ) : (
                    <form onSubmit={handleCreateEmployeeInTerminal} className="space-y-3 text-xs">
                      <div className="grid grid-cols-2 gap-2.5">
                        <input
                          required
                          placeholder="NIK (mis. PKG-009)"
                          value={newEmpForm.nik}
                          onChange={(e) =>
                            setNewEmpForm({ ...newEmpForm, nik: e.target.value })
                          }
                          className="font-mono-num rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-[#1C1917]"
                        />
                        <input
                          required
                          placeholder="Nama Lengkap"
                          value={newEmpForm.name}
                          onChange={(e) =>
                            setNewEmpForm({ ...newEmpForm, name: e.target.value })
                          }
                          className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-[#1C1917]"
                        />
                      </div>
                      <input
                        type="email"
                        placeholder="Email Perusahaan (opsional)"
                        value={newEmpForm.email}
                        onChange={(e) =>
                          setNewEmpForm({ ...newEmpForm, email: e.target.value })
                        }
                        className="w-full rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-[#1C1917]"
                      />
                      <div className="grid grid-cols-2 gap-2.5">
                        <input
                          required
                          placeholder="Departemen"
                          value={newEmpForm.department}
                          onChange={(e) =>
                            setNewEmpForm({ ...newEmpForm, department: e.target.value })
                          }
                          className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-[#1C1917]"
                        />
                        <input
                          required
                          placeholder="Jabatan"
                          value={newEmpForm.role}
                          onChange={(e) =>
                            setNewEmpForm({ ...newEmpForm, role: e.target.value })
                          }
                          className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-[#1C1917]"
                        />
                      </div>

                      {/* Gender selector for Mas/Mbak gesture & voice */}
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setNewEmpForm({ ...newEmpForm, gender: 'L' })}
                          className={`rounded-xl border py-2 text-xs font-bold ${
                            newEmpForm.gender === 'L'
                              ? 'border-[#0F172A] bg-[#0F172A] text-white'
                              : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#57534E]'
                          }`}
                        >
                          Laki-laki (Mas • Jempol)
                        </button>
                        <button
                          type="button"
                          onClick={() => setNewEmpForm({ ...newEmpForm, gender: 'P' })}
                          className={`rounded-xl border py-2 text-xs font-bold ${
                            newEmpForm.gender === 'P'
                              ? 'border-[#0F172A] bg-[#0F172A] text-white'
                              : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#57534E]'
                          }`}
                        >
                          Perempuan (Mbak • 2 Jari)
                        </button>
                      </div>

                      <div className="flex gap-1.5">
                        {shifts.map((s) => (
                          <button
                            key={s.id}
                            type="button"
                            onClick={() => setNewEmpForm({ ...newEmpForm, shift_id: s.id })}
                            className={`flex-1 rounded-xl border px-2 py-2 text-[11px] font-semibold transition ${
                              newEmpForm.shift_id === s.id
                                ? 'border-[#0F172A] bg-[#0F172A] text-white'
                                : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#57534E]'
                            }`}
                          >
                            {s.name}
                          </button>
                        ))}
                      </div>
                      {enrollStatus && (
                        <div className="rounded-xl bg-rose-50 px-3 py-2 text-rose-700">
                          {enrollStatus}
                        </div>
                      )}
                      <button
                        type="submit"
                        disabled={enrollBusy}
                        className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[#0F172A] py-3 font-bold text-white"
                      >
                        <UserPlus className="h-4 w-4 text-[#2563EB]" />
                        Simpan Data & Lanjut Daftarkan Wajah
                      </button>
                    </form>
                  )}
                </div>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
