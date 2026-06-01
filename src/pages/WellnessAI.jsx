import { useState, useRef, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Camera,
  Smile,
  Frown,
  Activity,
  Brain,
  Shield,
  Heart,
  Mic,
  MicOff,
  Loader2,
  Sparkles,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { loadWellnessModels, runMultimodalScan } from '../lib/wellnessMultimodal';

const EMOTION_COLORS = {
  happy: '#10b981',
  neutral: '#64748b',
  sad: '#3b82f6',
  angry: '#ef4444',
  fearful: '#f59e0b',
  disgusted: '#8b5cf6',
  surprised: '#06b6d4',
};

const WellnessAI = () => {
  const [stream, setStream] = useState(null);
  const [isScanning, setIsScanning] = useState(false);
  const [results, setResults] = useState(null);
  const [error, setError] = useState(null);
  const [modelsReady, setModelsReady] = useState(false);
  const [modelsLoading, setModelsLoading] = useState(true);
  const [voiceEnabled, setVoiceEnabled] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [voiceBlob, setVoiceBlob] = useState(null);
  const [cameraReady, setCameraReady] = useState(false);

  const videoRef = useRef(null);
  const mediaRecorderRef = useRef(null);
  const voiceChunksRef = useRef([]);

  useEffect(() => {
    loadWellnessModels()
      .then(() => setModelsReady(true))
      .catch(() => toast.error('Could not load AI models. Refresh the page.'))
      .finally(() => setModelsLoading(false));
  }, []);

  const startCamera = async () => {
    try {
      setCameraReady(false);
      const mediaStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
        audio: voiceEnabled,
      });
      setStream(mediaStream);
      setError(null);
    } catch (err) {
      console.error('Camera access error:', err);
      setError('Camera access denied or not available. Please allow permissions in your browser.');
    }
  };

  useEffect(() => {
    const video = videoRef.current;
    if (!stream || !video) {
      setCameraReady(false);
      return undefined;
    }

    video.srcObject = stream;
    video.muted = true;
    video.playsInline = true;

    const markReady = () => {
      if (video.videoWidth > 0 && video.videoHeight > 0) {
        setCameraReady(true);
      }
    };

    video.addEventListener('loadedmetadata', markReady);
    video.addEventListener('loadeddata', markReady);
    video.addEventListener('playing', markReady);

    video.play().then(markReady).catch(() => {
      setError('Could not start video playback. Try another browser or reload the page.');
    });

    return () => {
      video.removeEventListener('loadedmetadata', markReady);
      video.removeEventListener('loadeddata', markReady);
      video.removeEventListener('playing', markReady);
    };
  }, [stream]);

  const stopCamera = useCallback(() => {
    if (stream) {
      stream.getTracks().forEach((track) => {
        track.stop();
        track.enabled = false;
      });
      if (videoRef.current) {
        videoRef.current.srcObject = null;
      }
      setStream(null);
      setCameraReady(false);
    }
    if (mediaRecorderRef.current?.state === 'recording') {
      mediaRecorderRef.current.stop();
    }
    setIsRecording(false);
  }, [stream]);

  const startVoiceRecording = async () => {
    if (!stream) {
      toast.error('Enable camera first (with voice option on).');
      return;
    }
    const audioTracks = stream.getAudioTracks();
    if (!audioTracks.length) {
      toast.error('Re-enable camera with voice analysis turned on.');
      return;
    }

    voiceChunksRef.current = [];
    const recorder = new MediaRecorder(new MediaStream(audioTracks));
    mediaRecorderRef.current = recorder;

    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) voiceChunksRef.current.push(e.data);
    };
    recorder.onstop = () => {
      const blob = new Blob(voiceChunksRef.current, { type: 'audio/webm' });
      setVoiceBlob(blob);
      toast.success('Voice sample captured');
    };

    recorder.start();
    setIsRecording(true);
    setTimeout(() => {
      if (recorder.state === 'recording') recorder.stop();
      setIsRecording(false);
    }, 3000);
  };

  const handleScan = async () => {
    if (!modelsReady) return;
    if (!cameraReady && !voiceBlob) {
      toast.error('Wait until the camera preview appears, or record a voice sample.');
      return;
    }

    setIsScanning(true);
    setResults(null);
    setError(null);

    try {
      const scan = await runMultimodalScan(cameraReady ? videoRef.current : null, voiceBlob);
      setResults(scan);
    } catch (err) {
      const message = err.message || 'Scan failed. Try again with your face centered.';
      setError(message);
      toast.error(message);
    } finally {
      setIsScanning(false);
    }
  };

  useEffect(() => () => stopCamera(), [stopCamera]);

  return (
    <div className="wellness-ai-page pt-32 pb-20 min-h-screen">
      <div className="container">
        <div className="text-center mb-12">
          <motion.div
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            className="badge mb-4 inline-flex items-center"
          >
            <Brain className="w-4 h-4 mr-2" />
            Multimodal AI · Face + Voice
          </motion.div>
          <h1 className="text-4xl md:text-6xl font-bold mb-4">
            Wellness <span className="gradient-text">AI Scanner</span>
          </h1>
          <p className="text-muted max-w-2xl mx-auto text-lg">
            Expression AI plus mouth and brow geometry refine sadness and stress detection. Hold a clear
            sad or relaxed face for the full scan. Processing stays in your browser.
          </p>
          {modelsLoading && (
            <p className="text-sm text-cyan-600 mt-4 flex items-center justify-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin" /> Loading detection models…
            </p>
          )}
        </div>

        <div className="grid md:grid-cols-2 gap-12 items-start">
          <div className="relative space-y-4">
            <div className="glass rounded-[3rem] overflow-hidden aspect-square relative bg-black/40 border border-white/10">
              {!stream ? (
                <div className="absolute inset-0 flex flex-col items-center justify-center p-8 text-center">
                  <div className="w-20 h-20 bg-primary/20 rounded-full flex items-center justify-center mb-6">
                    <Camera className="w-10 h-10 text-primary" />
                  </div>
                  <h3 className="text-xl font-bold mb-4">Start multimodal scan</h3>
                  <p className="text-muted mb-4 text-sm">
                    Uses TensorFlow.js face-expression networks (FER-trained weights).
                  </p>
                  <label className="flex items-center gap-2 text-sm text-muted mb-6 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={voiceEnabled}
                      onChange={(e) => setVoiceEnabled(e.target.checked)}
                      className="rounded"
                    />
                    Include voice stress analysis (microphone)
                  </label>
                  <button
                    className="btn btn-primary px-8"
                    onClick={startCamera}
                    disabled={!modelsReady}
                  >
                    {modelsReady ? 'Enable Camera' : 'Loading models…'}
                  </button>
                </div>
              ) : (
                <>
                  <video
                    ref={videoRef}
                    autoPlay
                    playsInline
                    muted
                    className="w-full h-full object-cover scale-x-[-1]"
                  />

                  <AnimatePresence>
                    {isScanning && (
                      <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        className="absolute inset-0 z-10"
                      >
                        <div className="absolute inset-0 border-4 border-primary/50 m-8 rounded-3xl" />
                        <motion.div
                          animate={{ top: ['10%', '90%', '10%'] }}
                          transition={{ duration: 2, repeat: Infinity, ease: 'linear' }}
                          className="absolute left-8 right-8 h-1 bg-primary shadow-[0_0_20px_var(--primary)] z-20"
                        />
                        <div className="absolute inset-0 bg-primary/10 backdrop-blur-[2px]" />
                        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 text-center z-30">
                          <p className="text-white font-bold text-lg uppercase tracking-widest bg-black/50 px-6 py-2 rounded-full">
                            Analyzing face{voiceBlob ? ' + voice' : ''}…
                          </p>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>

                  <div className="absolute bottom-8 left-1/2 -translate-x-1/2 z-20 flex flex-wrap gap-3 justify-center px-4">
                    {!isScanning && (
                      <>
                        {!cameraReady && (
                          <p className="absolute top-4 left-1/2 -translate-x-1/2 z-20 text-xs bg-black/60 text-white px-3 py-1 rounded-full">
                            Starting camera…
                          </p>
                        )}
                        <button
                          className="btn btn-primary px-8 shadow-2xl shadow-primary/40"
                          onClick={handleScan}
                          disabled={!modelsReady || (!cameraReady && !voiceBlob)}
                        >
                          <Sparkles className="w-4 h-4 mr-2 inline" />
                          Run detection
                        </button>
                        {voiceEnabled && (
                          <button
                            type="button"
                            className={`btn btn-outline px-5 ${isRecording ? 'border-red-400 text-red-400' : ''}`}
                            onClick={startVoiceRecording}
                            disabled={isRecording}
                          >
                            {isRecording ? (
                              <MicOff className="w-4 h-4" />
                            ) : (
                              <Mic className="w-4 h-4" />
                            )}
                            <span className="ml-2">{voiceBlob ? 'Re-record voice' : 'Record 3s voice'}</span>
                          </button>
                        )}
                        <button
                          className="btn btn-outline bg-black/40 px-6 border-white/20"
                          onClick={stopCamera}
                        >
                          Turn off
                        </button>
                      </>
                    )}
                  </div>
                </>
              )}
            </div>
            {error && <p className="text-red-500 text-center text-sm">{error}</p>}
            {stream && cameraReady && (
              <p className="text-center text-sm text-emerald-600">✓ Camera ready — you can run detection</p>
            )}
            {voiceBlob && (
              <p className="text-center text-sm text-emerald-600">✓ Voice sample ready for next scan</p>
            )}
          </div>

          <div className="space-y-8">
            <AnimatePresence mode="wait">
              {!results && !isScanning ? (
                <motion.div
                  key="placeholder"
                  initial={{ opacity: 0, x: 20 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -20 }}
                  className="glass p-12 rounded-[3rem] text-center"
                >
                  <Activity className="w-16 h-16 text-muted mx-auto mb-6 opacity-20" />
                  <h3 className="text-2xl font-bold mb-4">No scan yet</h3>
                  <p className="text-muted">
                    Enable the camera, optionally record your voice, then run detection for emotion,
                    stress level, review, and personalized tips.
                  </p>
                </motion.div>
              ) : isScanning ? (
                <motion.div
                  key="scanning"
                  initial={{ opacity: 0, x: 20 }}
                  animate={{ opacity: 1, x: 0 }}
                  className="glass p-12 rounded-[3rem] space-y-8"
                >
                  {[1, 2, 3].map((i) => (
                    <div key={i} className="space-y-2">
                      <div className="h-4 w-32 bg-slate-200 rounded-full animate-pulse" />
                      <div className="h-8 w-full bg-slate-100 rounded-full animate-pulse" />
                    </div>
                  ))}
                </motion.div>
              ) : (
                <motion.div
                  key="results"
                  initial={{ opacity: 0, x: 20 }}
                  animate={{ opacity: 1, x: 0 }}
                  className="space-y-6"
                >
                  <div className="grid grid-cols-2 gap-6">
                    <div className="glass p-8 rounded-[2.5rem] border-t-4 border-primary">
                      <div className="flex items-center gap-3 mb-4">
                        <Smile className="text-primary" />
                        <span className="text-sm font-bold uppercase tracking-wider text-muted">Wellbeing</span>
                      </div>
                      <div className="text-4xl font-bold mb-2">{results.wellbeing}%</div>
                      <div className="w-full h-2 bg-slate-200 rounded-full overflow-hidden">
                        <motion.div
                          initial={{ width: 0 }}
                          animate={{ width: `${results.wellbeing}%` }}
                          className="h-full bg-primary"
                        />
                      </div>
                    </div>
                    <div className="glass p-8 rounded-[2.5rem] border-t-4 border-amber-500">
                      <div className="flex items-center gap-3 mb-4">
                        <Frown className="text-amber-500" />
                        <span className="text-sm font-bold uppercase tracking-wider text-muted">Stress</span>
                      </div>
                      <div className="text-4xl font-bold mb-2">{results.stressLevel}%</div>
                      <div className="w-full h-2 bg-slate-200 rounded-full overflow-hidden">
                        <motion.div
                          initial={{ width: 0 }}
                          animate={{ width: `${results.stressLevel}%` }}
                          className="h-full bg-amber-500"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="glass p-8 rounded-[2.5rem]">
                    <div className="flex items-center gap-4 mb-4">
                      <div className="w-12 h-12 bg-primary/20 rounded-2xl flex items-center justify-center">
                        <Heart className="text-primary" />
                      </div>
                      <div>
                        <h4 className="text-xl font-bold">
                          {results.emotion}{' '}
                          <span className="text-sm font-normal text-muted">
                            ({results.emotionConfidence}% confidence)
                          </span>
                        </h4>
                        <p className="text-sm text-muted">
                          {results.modalities.voice ? 'Multimodal: face + voice' : 'Visual analysis only'} ·{' '}
                          {results.modalities.framesAnalyzed} frames
                        </p>
                      </div>
                    </div>

                    <div className="mb-6 space-y-2">
                      <h5 className="text-xs font-bold uppercase tracking-widest text-muted">Expression breakdown</h5>
                      {Object.entries(results.expressions)
                        .sort((a, b) => b[1] - a[1])
                        .map(([key, value]) => (
                          <div key={key} className="flex items-center gap-3 text-sm">
                            <span className="w-20 capitalize text-muted">{key}</span>
                            <div className="flex-1 h-2 bg-slate-100 rounded-full overflow-hidden">
                              <div
                                className="h-full rounded-full transition-all"
                                style={{
                                  width: `${Math.round(value * 100)}%`,
                                  backgroundColor: EMOTION_COLORS[key] || '#94a3b8',
                                }}
                              />
                            </div>
                            <span className="w-10 text-right font-medium">{Math.round(value * 100)}%</span>
                          </div>
                        ))}
                    </div>

                    <div className="mb-6 p-4 rounded-2xl bg-slate-50 border border-slate-200">
                      <h5 className="font-bold text-sm uppercase tracking-widest text-primary mb-2">AI review</h5>
                      <p className="text-muted text-sm leading-relaxed">{results.review}</p>
                    </div>

                    <div className="space-y-4">
                      <h5 className="font-bold text-sm uppercase tracking-widest text-primary">Tips for you</h5>
                      {results.tips.map((tip) => (
                        <div key={tip} className="flex gap-3 items-start">
                          <Shield className="w-5 h-5 text-primary mt-0.5 shrink-0" />
                          <p className="text-muted text-sm">{tip}</p>
                        </div>
                      ))}
                    </div>
                  </div>

                  <button className="btn btn-outline w-full py-4 rounded-3xl" onClick={handleScan}>
                    Scan again
                  </button>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>

        <div className="grid md:grid-cols-3 gap-8 mt-24">
          <div className="glass p-8 rounded-3xl">
            <h4 className="font-bold mb-4 flex items-center gap-2">
              <Brain className="w-5 h-5 text-primary" /> Trained models
            </h4>
            <p className="text-sm text-muted">
              Face-expression network (FER+) runs locally via TensorFlow.js — no cloud upload of your video.
            </p>
          </div>
          <div className="glass p-8 rounded-3xl">
            <h4 className="font-bold mb-4 flex items-center gap-2">
              <Mic className="w-5 h-5 text-secondary" /> Voice modality
            </h4>
            <p className="text-sm text-muted">
              Optional 3-second voice sample adds pitch and energy variability to refine stress scoring.
            </p>
          </div>
          <div className="glass p-8 rounded-3xl">
            <h4 className="font-bold mb-4 flex items-center gap-2">
              <Heart className="w-5 h-5 text-pink-500" /> Not medical advice
            </h4>
            <p className="text-sm text-muted">
              Wellness estimates support self-awareness only. See a professional for diagnosis or crisis support.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};

export default WellnessAI;
