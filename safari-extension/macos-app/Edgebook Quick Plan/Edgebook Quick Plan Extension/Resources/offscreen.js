/* Edgebook Quick Plan — Chromium Offscreen Recorder (tabCapture + mic mix, zero "Stop sharing" banner). */
(() => {
  "use strict";

  const api = globalThis.chrome ?? globalThis.browser;
  let recorder = null;
  let tabStream = null;
  let micStream = null;
  let mixCtx = null;
  let micQueue = [];
  let micPort = null;
  let chunks = [];
  let startAt = 0;
  let tickTimer = 0;

  function pickMime() {
    const list = [
      "video/webm;codecs=vp9,opus",
      "video/webm;codecs=vp8,opus",
      "video/webm;codecs=vp9",
      "video/webm;codecs=vp8",
      "video/webm",
    ];
    return list.find((m) => typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(m)) || "";
  }

  function cleanup() {
    clearInterval(tickTimer);
    tickTimer = 0;
    if (tabStream) {
      for (const t of tabStream.getTracks()) t.stop();
      tabStream = null;
    }
    if (micStream) {
      for (const t of micStream.getTracks()) t.stop();
      micStream = null;
    }
    if (mixCtx) {
      try { void mixCtx.close(); } catch { /* ignore */ }
      mixCtx = null;
    }
    micQueue = [];
  }

  // Receive relayed Int16 PCM mic samples from TradingView tab when offscreen lacks its own mic grant
  api.runtime.onConnect?.addListener((port) => {
    if (port.name !== "eb-offscreen-mic") return;
    micPort = port;
    port.onMessage.addListener((msg) => {
      if (!msg || msg.type !== "mic-pcm" || !Array.isArray(msg.samples)) return;
      for (let i = 0; i < msg.samples.length; i++) {
        micQueue.push(msg.samples[i] / 32768);
      }
      if (micQueue.length > 96000) micQueue.splice(0, micQueue.length - 48000);
    });
    port.onDisconnect.addListener(() => {
      if (micPort === port) micPort = null;
    });
  });

  function sendChunks(blob, mimeType, durationSec) {
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = async () => {
        try {
          const dataUrl = String(reader.result || "");
          const comma = dataUrl.indexOf(",");
          const b64 = comma >= 0 ? dataUrl.slice(comma + 1) : "";
          const SLICE = 1_500_000;
          const total = Math.max(1, Math.ceil(b64.length / SLICE));
          for (let i = 0; i < total; i++) {
            await api.runtime.sendMessage({
              type: "EDGEBOOK_TAB_REC_CHUNK",
              index: i,
              total,
              data: b64.slice(i * SLICE, (i + 1) * SLICE),
            });
          }
          await api.runtime.sendMessage({
            type: "EDGEBOOK_TAB_REC_DONE",
            mimeType,
            durationSec,
            recordedAt: Date.now(),
          });
        } catch {
          /* ignore */
        } finally {
          resolve();
        }
      };
      reader.onerror = () => resolve();
      reader.readAsDataURL(blob);
    });
  }

  async function startCapture(streamId, hasTabAudio = true) {
    if (recorder && recorder.state !== "inactive") {
      return { ok: true, alreadyActive: true };
    }
    cleanup();

    try {
      tabStream = await navigator.mediaDevices.getUserMedia({
        audio: hasTabAudio
          ? { mandatory: { chromeMediaSource: "tab", chromeMediaSourceId: streamId } }
          : false,
        video: { mandatory: { chromeMediaSource: "tab", chromeMediaSourceId: streamId, maxFrameRate: 20 } },
      });
    } catch {
      if (hasTabAudio) return startCapture(streamId, false);
      return { ok: false, error: "tab_stream_failed" };
    }

    // Try direct offscreen mic first (zero latency if granted), plus bridge relayed mic PCM into a mixed audio track
    try {
      micStream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
        video: false,
      });
    } catch {
      micStream = null;
    }

    const audioTracks = [];
    try {
      const Ctx = globalThis.AudioContext || globalThis.webkitAudioContext;
      if (Ctx) {
        mixCtx = new Ctx({ sampleRate: 48000 });
        const dest = mixCtx.createMediaStreamDestination();
        if (tabStream.getAudioTracks().length > 0) {
          mixCtx.createMediaStreamSource(tabStream).connect(dest);
        }
        if (micStream && micStream.getAudioTracks().length > 0) {
          mixCtx.createMediaStreamSource(micStream).connect(dest);
        } else if (mixCtx.audioWorklet) {
          // Pull relayed Int16 PCM samples from the TradingView tab mic stream via AudioWorkletNode
          const workletCode = `
            class MicRelayProcessor extends AudioWorkletProcessor {
              constructor() {
                super();
                this.q = [];
                this.port.onmessage = (e) => {
                  const arr = e.data;
                  if (arr && arr.length) {
                    for (let i = 0; i < arr.length; i++) this.q.push(arr[i]);
                    if (this.q.length > 48000) this.q.splice(0, this.q.length - 48000);
                  }
                };
              }
              process(_inputs, outputs) {
                const out = outputs[0]?.[0];
                if (!out) return true;
                const n = out.length;
                const take = Math.min(n, this.q.length);
                for (let i = 0; i < take; i++) out[i] = this.q[i];
                if (take > 0) this.q.splice(0, take);
                for (let i = take; i < n; i++) out[i] = 0;
                return true;
              }
            }
            registerProcessor("eb-mic-relay", MicRelayProcessor);
          `;
          const workletUrl = URL.createObjectURL(new Blob([workletCode], { type: "application/javascript" }));
          try {
            await mixCtx.audioWorklet.addModule(workletUrl);
            const node = new AudioWorkletNode(mixCtx, "eb-mic-relay", { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [1] });
            const flushTimer = setInterval(() => {
              if (!mixCtx || mixCtx.state === "closed") {
                clearInterval(flushTimer);
                return;
              }
              if (micQueue.length > 0) {
                const batch = micQueue.splice(0, micQueue.length);
                node.port.postMessage(batch);
              }
            }, 20);
            node.connect(dest);
          } finally {
            URL.revokeObjectURL(workletUrl);
          }
        }
        audioTracks.push(...dest.stream.getAudioTracks());
      }
    } catch {
      audioTracks.push(...tabStream.getAudioTracks());
    }

    const combined = new MediaStream([...tabStream.getVideoTracks(), ...audioTracks]);
    chunks = [];
    startAt = Date.now();
    const mime = pickMime();
    const opts = mime
      ? { mimeType: mime, videoBitsPerSecond: 750_000, audioBitsPerSecond: 64_000 }
      : { videoBitsPerSecond: 750_000, audioBitsPerSecond: 64_000 };

    const rec = new MediaRecorder(combined, opts);
    recorder = rec;
    rec.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) chunks.push(ev.data);
    };
    rec.onstop = async () => {
      clearInterval(tickTimer);
      tickTimer = 0;
      const dur = Math.max(1, Math.round((Date.now() - startAt) / 1000));
      const finalMime = rec.mimeType || mime || "video/webm";
      const blob = new Blob(chunks, { type: finalMime });
      chunks = [];
      recorder = null;
      cleanup();
      void api.runtime.sendMessage({ type: "EDGEBOOK_TAB_REC_STATE", active: false, elapsedSec: 0 }).catch(() => {});
      if (blob.size > 0) {
        await sendChunks(blob, finalMime, dur);
      } else {
        void api.runtime.sendMessage({ type: "EDGEBOOK_TAB_REC_DONE", empty: true }).catch(() => {});
      }
    };

    rec.start(1000);
    void api.runtime.sendMessage({ type: "EDGEBOOK_TAB_REC_STATE", active: true, elapsedSec: 0 }).catch(() => {});
    tickTimer = setInterval(() => {
      const elapsedSec = Math.max(0, Math.floor((Date.now() - startAt) / 1000));
      void api.runtime.sendMessage({ type: "EDGEBOOK_TAB_REC_STATE", active: true, elapsedSec }).catch(() => {});
    }, 1000);

    return { ok: true, hasMic: Boolean(micStream) || Boolean(micPort) };
  }

  api.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || typeof msg !== "object") return false;
    if (msg.type === "EDGEBOOK_OFFSCREEN_START") {
      void startCapture(msg.streamId).then(sendResponse, () => sendResponse({ ok: false }));
      return true;
    }
    if (msg.type === "EDGEBOOK_OFFSCREEN_STOP") {
      if (recorder && recorder.state !== "inactive") {
        try { recorder.stop(); } catch { /* ignore */ }
      } else {
        cleanup();
        void api.runtime.sendMessage({ type: "EDGEBOOK_TAB_REC_STATE", active: false, elapsedSec: 0 }).catch(() => {});
      }
      sendResponse({ ok: true });
      return false;
    }
    return false;
  });
})();
