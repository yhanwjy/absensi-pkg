import { FilesetResolver, HandLandmarker, type NormalizedLandmark } from '@mediapipe/tasks-vision';

export type HandPose = 'THUMBS_UP' | 'TWO_FINGERS' | 'NONE';

let handLandmarker: HandLandmarker | null = null;
let handLoadPromise: Promise<HandLandmarker> | null = null;

export async function loadHandLandmarker(): Promise<HandLandmarker> {
  if (handLandmarker) return handLandmarker;
  if (!handLoadPromise) {
    handLoadPromise = (async () => {
      const vision = await FilesetResolver.forVisionTasks(
        'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@latest/wasm'
      );
      const modelUrl =
        'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

      try {
        handLandmarker = await HandLandmarker.createFromOptions(vision, {
          baseOptions: { modelAssetPath: modelUrl, delegate: 'GPU' },
          runningMode: 'VIDEO',
          numHands: 1,
        });
      } catch {
        handLandmarker = await HandLandmarker.createFromOptions(vision, {
          baseOptions: { modelAssetPath: modelUrl, delegate: 'CPU' },
          runningMode: 'VIDEO',
          numHands: 1,
        });
      }
      return handLandmarker;
    })().catch((err) => {
      handLoadPromise = null;
      throw err;
    });
  }
  return handLoadPromise;
}

function dist2D(a: NormalizedLandmark, b: NormalizedLandmark): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.hypot(dx, dy);
}

export function classifyHandPose(lm: NormalizedLandmark[]): HandPose {
  if (!lm || lm.length < 21) return 'NONE';

  const wrist = lm[0];
  const palmSize = Math.max(0.04, dist2D(wrist, lm[9]));

  const isFingerExtendedUp = (mcpIdx: number, pipIdx: number, tipIdx: number) => {
    const tipDist = dist2D(wrist, lm[tipIdx]);
    const pipDist = dist2D(wrist, lm[pipIdx]);
    const mcpDist = dist2D(wrist, lm[mcpIdx]);
    return tipDist > pipDist * 1.12 && tipDist > mcpDist * 1.25 && lm[tipIdx].y < lm[pipIdx].y;
  };

  const isFingerCurled = (mcpIdx: number, pipIdx: number, tipIdx: number) => {
    const tipDist = dist2D(wrist, lm[tipIdx]);
    const pipDist = dist2D(wrist, lm[pipIdx]);
    const mcpDist = dist2D(wrist, lm[mcpIdx]);
    return tipDist < pipDist * 1.05 || tipDist < mcpDist * 1.22;
  };

  const indexUp = isFingerExtendedUp(5, 6, 8);
  const middleUp = isFingerExtendedUp(9, 10, 12);
  const ringUp = isFingerExtendedUp(13, 14, 16);
  const pinkyUp = isFingerExtendedUp(17, 18, 20);

  // Check Peace / 2 Fingers (Index + Middle up, Ring + Pinky down)
  if (indexUp && middleUp && !ringUp && !pinkyUp) {
    return 'TWO_FINGERS';
  }

  // Check Thumbs Up (Thumb pointing sharply upward, other 4 fingers curled)
  const thumbUp =
    lm[4].y < lm[3].y &&
    lm[3].y < lm[2].y &&
    lm[2].y - lm[4].y > palmSize * 0.25 &&
    dist2D(lm[4], lm[5]) > palmSize * 0.45;

  const indexCurled = isFingerCurled(5, 6, 8);
  const middleCurled = isFingerCurled(9, 10, 12);
  const ringCurled = isFingerCurled(13, 14, 16);
  const pinkyCurled = isFingerCurled(17, 18, 20);

  if (thumbUp && indexCurled && middleCurled && ringCurled && pinkyCurled) {
    return 'THUMBS_UP';
  }

  return 'NONE';
}

export function detectHandPoseFromVideo(
  video: HTMLVideoElement
): { pose: HandPose; landmarks: NormalizedLandmark[] | null } {
  if (!handLandmarker || video.readyState < 2) {
    return { pose: 'NONE', landmarks: null };
  }
  const res = handLandmarker.detectForVideo(video, performance.now());
  if (!res.landmarks || res.landmarks.length === 0) {
    return { pose: 'NONE', landmarks: null };
  }
  const lm = res.landmarks[0];
  return { pose: classifyHandPose(lm), landmarks: lm };
}

export function speakIndonesianPrompt(text: string) {
  try {
    if (typeof window === 'undefined' || !('speechSynthesis' in window) || !text) return;
    const synth = window.speechSynthesis;

    const doSpeak = () => {
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = 'id-ID';
      utter.rate = 1.02;
      utter.pitch = 1.04;
      const voices = synth.getVoices();
      const idVoice = voices.find((v) => v.lang.toLowerCase().startsWith('id'));
      if (idVoice) utter.voice = idVoice;
      // Keep global ref so Chromium GC does not cancel long utterances prematurely
      (window as unknown as { __pkgUtter?: SpeechSynthesisUtterance }).__pkgUtter = utter;
      synth.speak(utter);
    };

    if (synth.speaking || synth.pending) {
      synth.cancel();
      setTimeout(doSpeak, 60);
    } else {
      doSpeak();
    }
  } catch {
    // Speech synthesis unavailable or blocked
  }
}
