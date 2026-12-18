import * as faceapi from '@vladmandic/face-api';
import type { FaceDescriptorItem } from './types';

const MODEL_LOCAL = '/models/';
const MODEL_CDN = 'https://cdn.jsdelivr.net/gh/vladmandic/face-api@master/model/';

let loadPromise: Promise<void> | null = null;
let loaded = false;

export function isFaceModelsLoaded(): boolean {
  return loaded;
}

async function loadFromBase(baseUri: string): Promise<void> {
  await Promise.all([
    faceapi.nets.tinyFaceDetector.loadFromUri(baseUri),
    faceapi.nets.faceLandmark68TinyNet.loadFromUri(baseUri),
    faceapi.nets.faceRecognitionNet.loadFromUri(baseUri),
  ]);
}

export async function loadFaceModels(): Promise<void> {
  if (loaded) return;
  if (!loadPromise) {
    loadPromise = (async () => {
      try {
        await loadFromBase(MODEL_LOCAL);
      } catch {
        await loadFromBase(MODEL_CDN);
      }
      loaded = true;
    })().catch((err) => {
      loadPromise = null;
      throw err;
    });
  }
  return loadPromise;
}

export interface FaceBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface DetectedFaceResult {
  box: FaceBox;
  score: number;
  landmarks: Array<{ x: number; y: number }>;
  descriptor: number[];
  totalFaces: number;
  secondaryBoxes: FaceBox[];
}

/**
 * Detects all faces in frame and strictly selects the front-most person
 * (largest bounding box area = closest to camera) when > 1 person is visible.
 */
export async function detectAndExtractFace(
  input: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement
): Promise<DetectedFaceResult | null> {
  if (!loaded) await loadFaceModels();

  const detections = await faceapi
    .detectAllFaces(
      input,
      new faceapi.TinyFaceDetectorOptions({ inputSize: 224, scoreThreshold: 0.45 })
    )
    .withFaceLandmarks(true)
    .withFaceDescriptors();

  if (!detections || detections.length === 0) return null;

  // Sort by bounding box area descending -> closest / front-most face first
  const sorted = [...detections].sort((a, b) => {
    const areaA = a.detection.box.width * a.detection.box.height;
    const areaB = b.detection.box.width * b.detection.box.height;
    return areaB - areaA;
  });

  const primary = sorted[0];
  const secondaryBoxes: FaceBox[] = sorted.slice(1).map((d) => ({
    x: d.detection.box.x,
    y: d.detection.box.y,
    width: d.detection.box.width,
    height: d.detection.box.height,
  }));

  return {
    box: {
      x: primary.detection.box.x,
      y: primary.detection.box.y,
      width: primary.detection.box.width,
      height: primary.detection.box.height,
    },
    score: primary.detection.score,
    landmarks: primary.landmarks.positions.map((p) => ({ x: p.x, y: p.y })),
    descriptor: Array.from(primary.descriptor),
    totalFaces: sorted.length,
    secondaryBoxes,
  };
}

export function matchFaceDescriptor(
  probe: number[],
  enrolled: FaceDescriptorItem[],
  threshold = 0.54
): { employee: FaceDescriptorItem; distance: number; confidencePct: number } | null {
  let best: { employee: FaceDescriptorItem; distance: number } | null = null;
  for (const emp of enrolled) {
    if (!emp.face_descriptor || emp.face_descriptor.length !== probe.length) continue;
    const dist = faceapi.euclideanDistance(probe, emp.face_descriptor);
    if (!best || dist < best.distance) {
      best = { employee: emp, distance: dist };
    }
  }
  if (!best || best.distance > threshold) return null;
  const confidencePct = Number(Math.max(60, Math.min(99.8, (1 - best.distance) * 125)).toFixed(1));
  return { ...best, confidencePct };
}

export function captureSquareThumbnail(
  videoOrImg: HTMLVideoElement | HTMLImageElement,
  size = 200
): string | null {
  try {
    const w =
      videoOrImg instanceof HTMLVideoElement ? videoOrImg.videoWidth : videoOrImg.naturalWidth;
    const h =
      videoOrImg instanceof HTMLVideoElement ? videoOrImg.videoHeight : videoOrImg.naturalHeight;
    if (!w || !h) return null;

    const minSide = Math.min(w, h);
    const sx = (w - minSide) / 2;
    const sy = (h - minSide) / 2;

    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(videoOrImg, sx, sy, minSide, minSide, 0, 0, size, size);
    return canvas.toDataURL('image/jpeg', 0.72);
  } catch {
    return null;
  }
}
