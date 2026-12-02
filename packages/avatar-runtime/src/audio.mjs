/** Real PCM envelope, not speech recognition or a fabricated viseme timeline. */
export function createAudioEnvelope(context, media, { audible, elementSources } = {}) {
  const isElement = typeof HTMLMediaElement !== 'undefined' && media instanceof HTMLMediaElement;
  const routeAudio = audible === true;
  let source, elementRecord;
  if (isElement && routeAudio) {
    elementRecord = elementSources?.get(media);
    if (!elementRecord) { elementRecord = { source: context.createMediaElementSource(media), bypass: false }; elementSources?.set(media, elementRecord); }
    source = elementRecord.source;
    if (elementRecord.bypass) { source.disconnect(context.destination); elementRecord.bypass = false; }
  } else {
    // Capturing an element preserves its existing playback owner. If unsupported,
    // callers can pass the actual voice MediaStream instead of rerouting sound.
    let stream = media;
    if (isElement) {
      const capture = media.captureStream || media.mozCaptureStream;
      if (!capture) throw new TypeError('This browser requires the original MediaStream for analyser-only audio');
      stream = capture.call(media);
    }
    if (!stream?.getAudioTracks?.().length) throw new TypeError('Audio animation requires a playing audio MediaStream or media element');
    source = context.createMediaStreamSource(stream);
  }
  const analyser = context.createAnalyser(); analyser.fftSize = 512; analyser.smoothingTimeConstant = .55;
  const output = context.createGain(); output.gain.value = routeAudio ? 1 : 0;
  source.connect(analyser); analyser.connect(output); output.connect(context.destination);
  const pcm = new Float32Array(analyser.fftSize);
  let amplitude = 0, lastSound = -Infinity, previous = performance.now(), disposed = false;
  return {
    sample(now) {
      if (disposed) return { phase: 'idle', amplitude: 0 };
      analyser.getFloatTimeDomainData(pcm);
      let energy = 0; for (const value of pcm) energy += value * value;
      const rms = Math.sqrt(energy / pcm.length);
      const desired = Math.min(1, Math.max(0, (rms - .006) * 5.5));
      const dt = Math.min(.1, Math.max(0, (now - previous) / 1000)); previous = now;
      amplitude += (desired - amplitude) * (1 - Math.exp(-dt / (desired > amplitude ? .025 : .075)));
      if (desired > .035) lastSound = now;
      return { phase: now - lastSound < 180 ? 'playing' : 'idle', amplitude };
    },
    dispose() {
      if (disposed) return; disposed = true;
      try { source.disconnect(analyser); } catch { /* Media source may already have ended. */ }
      analyser.disconnect(); output.disconnect();
      if (elementRecord && routeAudio) { source.connect(context.destination); elementRecord.bypass = true; }
    },
  };
}
