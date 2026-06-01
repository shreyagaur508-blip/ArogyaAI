import * as faceapi from '@vladmandic/face-api';

const MODEL_URL = '/models';
const EMOTION_LABELS = {
  angry: 'Angry',
  disgusted: 'Disgusted',
  fearful: 'Anxious / Fearful',
  happy: 'Happy',
  neutral: 'Neutral',
  sad: 'Sad',
  surprised: 'Surprised',
};

let modelsLoaded = false;
let modelsLoading = null;

const clamp = (value, min = 0, max = 100) => Math.min(max, Math.max(min, value));
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const EMOTION_KEYS = ['angry', 'disgusted', 'fearful', 'happy', 'neutral', 'sad', 'surprised'];

function expressionsToObject(expressions) {
  if (!expressions) return null;

  const fromSorted =
    typeof expressions.asSortedArray === 'function'
      ? expressions.asSortedArray().reduce((acc, { expression, probability }) => {
          acc[expression] = probability;
          return acc;
        }, {})
      : null;

  const direct = {};
  for (const key of EMOTION_KEYS) {
    const value = expressions[key];
    if (typeof value === 'number' && !Number.isNaN(value)) {
      direct[key] = value;
    }
  }

  const merged = { ...(fromSorted || {}), ...direct };
  if (!Object.keys(merged).length) return null;

  const total = EMOTION_KEYS.reduce((sum, key) => sum + (merged[key] || 0), 0);
  if (total <= 0) return merged;

  const normalized = {};
  for (const key of EMOTION_KEYS) {
    normalized[key] = (merged[key] || 0) / total;
  }
  return normalized;
}

/** Mouth corner droop relative to lip center — boosts sad when geometry matches a frown. */
function mouthSadnessFromLandmarks(landmarks) {
  if (!landmarks?.getMouth) return 0;
  const mouth = landmarks.getMouth();
  if (!mouth || mouth.length < 10) return 0;

  const left = mouth[0];
  const right = mouth[6];
  const top = mouth[3];
  const bottom = mouth[9];
  const mouthMidY = (top.y + bottom.y) / 2;
  const cornerY = (left.y + right.y) / 2;
  const mouthHeight = Math.max(bottom.y - top.y, 1);
  const droop = (cornerY - mouthMidY) / mouthHeight;
  return clamp(droop * 2.2, 0, 1);
}

/** Inner brow raise / eye squeeze — correlates with sad or worried expressions. */
function browDistressFromLandmarks(landmarks) {
  const pts = landmarks?.positions;
  if (!pts || pts.length < 48) return 0;

  const leftBrowInner = pts[21];
  const rightBrowInner = pts[22];
  const leftEyeTop = pts[37];
  const rightEyeTop = pts[43];
  const eyeSpan = Math.hypot(rightBrowInner.x - leftBrowInner.x, rightBrowInner.y - leftBrowInner.y) || 1;
  const browRaise =
    (leftEyeTop.y - leftBrowInner.y + (rightEyeTop.y - rightBrowInner.y)) / 2;
  return clamp((browRaise / eyeSpan - 0.08) * 3.5, 0, 1);
}

function refineExpressionsWithLandmarks(expressions, landmarks) {
  const mouthSad = mouthSadnessFromLandmarks(landmarks);
  const browStress = browDistressFromLandmarks(landmarks);
  const geometrySad = clamp(mouthSad * 0.7 + browStress * 0.3, 0, 1);

  const refined = { ...expressions };
  const boost = geometrySad * 0.45;
  refined.sad = clamp((refined.sad || 0) + boost, 0, 1);
  refined.fearful = clamp((refined.fearful || 0) + browStress * 0.15, 0, 1);
  refined.happy = clamp((refined.happy || 0) - mouthSad * 0.35, 0, 1);

  const total = EMOTION_KEYS.reduce((sum, key) => sum + (refined[key] || 0), 0);
  if (total <= 0) return refined;
  const normalized = {};
  for (const key of EMOTION_KEYS) {
    normalized[key] = (refined[key] || 0) / total;
  }
  return normalized;
}

export async function loadWellnessModels() {
  if (modelsLoaded) return;
  if (modelsLoading) return modelsLoading;

  modelsLoading = Promise.all([
    faceapi.nets.ssdMobilenetv1.loadFromUri(MODEL_URL),
    faceapi.nets.faceLandmark68TinyNet.loadFromUri(MODEL_URL),
    faceapi.nets.faceExpressionNet.loadFromUri(MODEL_URL),
  ]).then(() => {
    modelsLoaded = true;
  });

  return modelsLoading;
}

function medianExpressions(samples) {
  if (!samples.length) return null;

  const median = {};
  for (const key of EMOTION_KEYS) {
    const values = samples.map((s) => s[key] || 0).sort((a, b) => a - b);
    const mid = Math.floor(values.length / 2);
    median[key] =
      values.length % 2 === 0 ? (values[mid - 1] + values[mid]) / 2 : values[mid];
  }

  const total = EMOTION_KEYS.reduce((sum, key) => sum + median[key], 0);
  if (total <= 0) return median;
  for (const key of EMOTION_KEYS) {
    median[key] /= total;
  }
  return median;
}

export function getDominantEmotion(expressions) {
  const negative = ['sad', 'angry', 'fearful', 'disgusted'];
  const topNegative = negative
    .map((key) => ({ key, score: expressions[key] || 0 }))
    .sort((a, b) => b.score - a.score)[0];
  const happyScore = expressions.happy || 0;
  const neutralScore = expressions.neutral || 0;

  if (topNegative.score >= 0.28 && topNegative.score >= happyScore * 0.85) {
    return {
      key: topNegative.key,
      label: EMOTION_LABELS[topNegative.key] || topNegative.key,
      confidence: Math.round(topNegative.score * 100),
    };
  }

  if (neutralScore >= 0.42 && neutralScore >= happyScore) {
    return {
      key: 'neutral',
      label: EMOTION_LABELS.neutral,
      confidence: Math.round(neutralScore * 100),
    };
  }

  const sorted = Object.entries(expressions).sort((a, b) => b[1] - a[1]);
  const [key, score] = sorted[0];
  return {
    key,
    label: EMOTION_LABELS[key] || key,
    confidence: Math.round(score * 100),
  };
}

export function computeVisualStress(expressions) {
  const sad = expressions.sad || 0;
  const angry = expressions.angry || 0;
  const fearful = expressions.fearful || 0;
  const disgusted = expressions.disgusted || 0;
  const surprised = expressions.surprised || 0;
  const happy = expressions.happy || 0;
  const neutral = expressions.neutral || 0;

  const negativeLoad = sad * 1 + angry * 0.95 + fearful * 0.9 + disgusted * 0.85 + surprised * 0.35;
  const positiveLoad = happy * 0.5 + neutral * 0.12;

  return clamp(Math.round((negativeLoad - positiveLoad) * 100));
}

export function computeWellbeingScore(expressions, stressLevel) {
  const happy = (expressions.happy || 0) * 100;
  const neutral = (expressions.neutral || 0) * 30;
  const sadPenalty = (expressions.sad || 0) * 45;
  return clamp(Math.round(happy + neutral + (100 - stressLevel) * 0.25 - sadPenalty));
}

function createDetectionCanvas(videoEl) {
  const canvas = document.createElement('canvas');
  canvas.width = videoEl.videoWidth;
  canvas.height = videoEl.videoHeight;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);
  return canvas;
}

/** Wait until the video element has frame dimensions (after stream is attached). */
export function waitForVideoReady(videoEl, timeoutMs = 10000) {
  return new Promise((resolve, reject) => {
    if (!videoEl) {
      reject(new Error('Camera element is missing. Turn the camera off and on again.'));
      return;
    }

    const isReady = () => videoEl.videoWidth > 0 && videoEl.videoHeight > 0 && videoEl.readyState >= 2;

    if (isReady()) {
      resolve(videoEl);
      return;
    }

    const cleanup = () => {
      clearTimeout(timer);
      videoEl.removeEventListener('loadedmetadata', onReady);
      videoEl.removeEventListener('loadeddata', onReady);
      videoEl.removeEventListener('playing', onReady);
      videoEl.removeEventListener('canplay', onReady);
    };

    const onReady = () => {
      if (isReady()) {
        cleanup();
        resolve(videoEl);
      }
    };

    videoEl.addEventListener('loadedmetadata', onReady);
    videoEl.addEventListener('loadeddata', onReady);
    videoEl.addEventListener('playing', onReady);
    videoEl.addEventListener('canplay', onReady);

    const timer = setTimeout(() => {
      cleanup();
      reject(
        new Error(
          'Camera is still starting. Ensure the lens is not blocked, then click Turn off and Enable Camera again.'
        )
      );
    }, timeoutMs);

    if (videoEl.paused) {
      videoEl.play().catch(() => {});
    }
  });
}

export async function analyzeFacialExpressions(videoEl, { samples = 8, intervalMs = 300 } = {}) {
  await loadWellnessModels();
  await waitForVideoReady(videoEl);

  videoEl.width = videoEl.videoWidth;
  videoEl.height = videoEl.videoHeight;

  const collected = [];
  const detectorOptions = new faceapi.SsdMobilenetv1Options({
    minConfidence: 0.5,
  });

  for (let i = 0; i < samples; i += 1) {
    const canvas = createDetectionCanvas(videoEl);
    const detection = await faceapi
      .detectSingleFace(canvas, detectorOptions)
      .withFaceLandmarks(true)
      .withFaceExpressions();

    let parsed = expressionsToObject(detection?.expressions);
    if (parsed && detection?.landmarks) {
      parsed = refineExpressionsWithLandmarks(parsed, detection.landmarks);
    }
    if (parsed) collected.push(parsed);
    if (i < samples - 1) await delay(intervalMs);
  }

  if (!collected.length) {
    throw new Error('No face detected. Center your face in good lighting and try again.');
  }

  const expressions = medianExpressions(collected);
  const dominant = getDominantEmotion(expressions);
  const stressLevel = computeVisualStress(expressions);
  const wellbeing = computeWellbeingScore(expressions, stressLevel);

  return { expressions, dominant, stressLevel, wellbeing, frameCount: collected.length };
}

function analyzeVoiceBuffer(audioBuffer) {
  const channel = audioBuffer.getChannelData(0);
  const sampleRate = audioBuffer.sampleRate;
  const frameSize = Math.floor(sampleRate * 0.03);
  const frames = [];

  for (let i = 0; i < channel.length - frameSize; i += frameSize) {
    const slice = channel.subarray(i, i + frameSize);
    let sumSq = 0;
    let crossings = 0;
    for (let j = 0; j < slice.length; j += 1) {
      sumSq += slice[j] * slice[j];
      if (j > 0 && Math.sign(slice[j]) !== Math.sign(slice[j - 1])) crossings += 1;
    }
    const rms = Math.sqrt(sumSq / slice.length);
    frames.push({ rms, zcr: crossings / slice.length });
  }

  if (!frames.length) {
    return { voiceStressScore: 50, pitchVariability: 0, energyVariability: 0 };
  }

  const rmsValues = frames.map((f) => f.rms);
  const zcrValues = frames.map((f) => f.zcr);
  const meanRms = rmsValues.reduce((a, b) => a + b, 0) / rmsValues.length;
  const meanZcr = zcrValues.reduce((a, b) => a + b, 0) / zcrValues.length;

  const rmsVar =
    rmsValues.reduce((sum, v) => sum + (v - meanRms) ** 2, 0) / rmsValues.length;
  const zcrVar =
    zcrValues.reduce((sum, v) => sum + (v - meanZcr) ** 2, 0) / zcrValues.length;

  const energyVariability = clamp(Math.sqrt(rmsVar) * 1200);
  const pitchVariability = clamp(Math.sqrt(zcrVar) * 800);
  const voiceStressScore = clamp(energyVariability * 0.45 + pitchVariability * 0.4 + meanZcr * 120);

  return { voiceStressScore, energyVariability, pitchVariability };
}

export async function analyzeVoiceStress(audioBlob) {
  if (!audioBlob || audioBlob.size < 500) {
    throw new Error('Voice sample is too short. Record at least 2 seconds.');
  }

  const audioContext = new AudioContext();
  try {
    const arrayBuffer = await audioBlob.arrayBuffer();
    const audioBuffer = await audioContext.decodeAudioData(arrayBuffer);

    if (audioBuffer.duration < 1.5) {
      throw new Error('Please record at least 2 seconds of speech.');
    }

    return analyzeVoiceBuffer(audioBuffer);
  } finally {
    await audioContext.close();
  }
}

export function fuseMultimodal(visual, voice = null) {
  const visualWeight = voice ? 0.72 : 1;
  const voiceWeight = voice ? 0.28 : 0;

  const stressLevel = clamp(
    Math.round(visual.stressLevel * visualWeight + (voice?.voiceStressScore ?? 0) * voiceWeight)
  );
  const wellbeing = clamp(
    Math.round(visual.wellbeing * visualWeight + (100 - (voice?.voiceStressScore ?? 50)) * voiceWeight * 0.35)
  );

  const dominant = visual.dominant;
  const review = buildReview(stressLevel, dominant, visual.expressions, !!voice);
  const tips = buildTips(stressLevel, dominant.key, visual.expressions);

  return {
    stressLevel,
    wellbeing,
    emotion: dominant.label,
    emotionKey: dominant.key,
    emotionConfidence: dominant.confidence,
    expressions: visual.expressions,
    review,
    tips,
    modalities: {
      visual: true,
      voice: Boolean(voice),
      framesAnalyzed: visual.frameCount,
    },
    voiceMetrics: voice
      ? {
          energyVariability: Math.round(voice.energyVariability),
          pitchVariability: Math.round(voice.pitchVariability),
        }
      : null,
  };
}

function buildReview(stress, dominant, expressions, hasVoice) {
  const emotion = dominant.label.toLowerCase();
  const voiceNote = hasVoice
    ? ' Voice tone was analyzed together with facial cues for a more complete stress estimate.'
    : ' Add a short voice sample next time for multimodal accuracy.';

  if (stress >= 75) {
    return `Your scan shows elevated stress (${stress}%) with a dominant ${emotion} signal (${dominant.confidence}% confidence). Micro-expressions suggest heightened tension — this is common during fatigue, worry, or overload.${voiceNote} Consider pausing demanding tasks and using the tips below.`;
  }

  if (stress >= 45) {
    return `Moderate stress (${stress}%) was detected with primary emotion: ${emotion} (${dominant.confidence}% confidence). You may be managing mixed feelings — neither fully relaxed nor highly strained.${voiceNote} Small recovery breaks can help stabilize mood.`;
  }

  if ((expressions.sad || 0) >= 0.3 || dominant.key === 'sad') {
    return `Facial cues suggest low mood or sadness (${dominant.confidence}% confidence) with stress around ${stress}%.${voiceNote} Be gentle with yourself today — rest, hydration, and connection can help.`;
  }

  if ((expressions.happy || 0) > 0.5 && stress < 35) {
    return `You appear relatively calm and positive. Stress is low (${stress}%) with ${emotion} as the leading expression.${voiceNote} Keep habits that are working for you.`;
  }

  return `Stress levels look manageable (${stress}%) with ${emotion} as the main detected state.${voiceNote} Stay mindful of sleep, hydration, and movement to maintain balance.`;
}

function buildTips(stress, emotionKey, expressions) {
  const tips = [];

  if (stress >= 70) {
    tips.push('Take 4-7-8 breathing: inhale 4s, hold 7s, exhale 8s — repeat 4 cycles.');
    tips.push('Step away from screens for 10 minutes and stretch your neck and shoulders.');
    tips.push('If stress persists or you feel unsafe, talk to a trusted person or mental health professional.');
  } else if (stress >= 45) {
    tips.push('Drink water and eat a light snack if you have not eaten recently.');
    tips.push('Try a 5-minute walk or gentle shoulder rolls to release physical tension.');
    tips.push('Write down one task to defer — reducing cognitive load often lowers stress quickly.');
  } else {
    tips.push('Maintain your current routine — sleep, hydration, and movement are supporting you well.');
    tips.push('Use this calm window for focused work or a mindfulness exercise you enjoy.');
  }

  if (emotionKey === 'sad' || (expressions.sad || 0) > 0.35) {
    tips.push('Low mood noted: reach out to someone you trust or do an activity that usually lifts you.');
  }
  if (emotionKey === 'fearful' || emotionKey === 'angry') {
    tips.push('Ground yourself: name 5 things you see, 4 you feel, 3 you hear, 2 you smell, 1 you taste.');
  }
  if (emotionKey === 'happy' || (expressions.happy || 0) > 0.5) {
    tips.push('Positive affect detected — note what helped today so you can repeat it tomorrow.');
  }

  return tips.slice(0, 5);
}

function buildVoiceOnlyVisual(voice) {
  const stressLevel = voice.voiceStressScore;
  const expressions = {
    neutral: 0.45,
    happy: stressLevel < 40 ? 0.25 : 0.1,
    sad: stressLevel > 55 ? 0.2 : 0.08,
    fearful: stressLevel > 65 ? 0.15 : 0.05,
    angry: 0.05,
    disgusted: 0.05,
    surprised: 0.05,
  };
  const dominant = getDominantEmotion(expressions);
  return {
    expressions,
    dominant: { ...dominant, label: 'Neutral (voice-based)' },
    stressLevel,
    wellbeing: computeWellbeingScore(expressions, stressLevel),
    frameCount: 0,
  };
}

export async function runMultimodalScan(videoEl, voiceBlob = null) {
  let voice = null;
  if (voiceBlob) {
    try {
      voice = await analyzeVoiceStress(voiceBlob);
    } catch {
      voice = null;
    }
  }

  let visual;
  if (videoEl) {
    try {
      visual = await analyzeFacialExpressions(videoEl);
    } catch (faceError) {
      if (!voice) throw faceError;
      visual = buildVoiceOnlyVisual(voice);
    }
  } else if (voice) {
    visual = buildVoiceOnlyVisual(voice);
  } else {
    throw new Error('Enable the camera or record a voice sample before scanning.');
  }

  const result = fuseMultimodal(visual, voice);
  if (!visual.frameCount && voice) {
    result.review =
      'Face scan was unavailable, so this result is based on your voice sample only. ' + result.review;
    result.modalities.visual = false;
  }
  return result;
}
