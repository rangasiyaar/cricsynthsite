import { useEffect, useState, useSyncExternalStore } from "react";

// Local camera, microphone and screen share. Nothing leaves the device until call servers are connected.
// Kept outside React so the lobby and the call screen share one stream instead of asking twice.

export interface MediaState {
  stream: MediaStream | null;
  screen: MediaStream | null;
  micOn: boolean;
  camOn: boolean;
  /** Why the camera or microphone isn't available, in plain words. */
  error: string | null;
  starting: boolean;
  devices: { audio: MediaDeviceInfo[]; video: MediaDeviceInfo[] };
  audioId?: string;
  videoId?: string;
}

let state: MediaState = { stream: null, screen: null, micOn: true, camOn: true, error: null, starting: false, devices: { audio: [], video: [] } };
const listeners = new Set<() => void>();
const set = (p: Partial<MediaState>) => {
  state = { ...state, ...p };
  listeners.forEach((l) => l());
};

export function useMedia(): MediaState {
  return useSyncExternalStore(
    (l) => { listeners.add(l); return () => listeners.delete(l); },
    () => state,
    () => state,
  );
}

function explain(e: unknown): string {
  const name = e instanceof DOMException ? e.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") return "The browser blocked the camera and microphone. Allow them in the address bar, then try again.";
  if (name === "NotFoundError" || name === "OverconstrainedError") return "No camera or microphone was found. You can still join and listen.";
  if (name === "NotReadableError") return "Another app is using the camera or microphone.";
  if (!navigator.mediaDevices?.getUserMedia) return "This browser can't use a camera here. Open the Workspace over https in a recent browser.";
  return "Couldn't start the camera or microphone.";
}

async function listDevices() {
  try {
    const all = await navigator.mediaDevices.enumerateDevices();
    set({ devices: { audio: all.filter((d) => d.kind === "audioinput"), video: all.filter((d) => d.kind === "videoinput") } });
  } catch {
    /* device list is a convenience */
  }
}

export async function startMedia(opts: { audioId?: string; videoId?: string } = {}) {
  if (state.starting) return;
  set({ starting: true, error: null });
  const old = state.stream;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: opts.audioId ? { deviceId: { exact: opts.audioId } } : { echoCancellation: true, noiseSuppression: true },
      video: opts.videoId ? { deviceId: { exact: opts.videoId }, width: { ideal: 1280 }, height: { ideal: 720 } } : { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: "user" },
    });
    old?.getTracks().forEach((t) => t.stop());
    stream.getAudioTracks().forEach((t) => (t.enabled = state.micOn));
    stream.getVideoTracks().forEach((t) => (t.enabled = state.camOn));
    set({
      stream,
      starting: false,
      audioId: stream.getAudioTracks()[0]?.getSettings().deviceId,
      videoId: stream.getVideoTracks()[0]?.getSettings().deviceId,
    });
    listDevices();
  } catch (e) {
    // Try audio only before giving up, so people without a camera can still talk.
    try {
      const audio = await navigator.mediaDevices.getUserMedia({ audio: true });
      old?.getTracks().forEach((t) => t.stop());
      set({ stream: audio, starting: false, camOn: false, error: "No camera available. You can join with audio." });
      listDevices();
    } catch {
      set({ starting: false, error: explain(e) });
    }
  }
}

export function setMic(on: boolean) {
  state.stream?.getAudioTracks().forEach((t) => (t.enabled = on));
  set({ micOn: on });
}

export function setCam(on: boolean) {
  state.stream?.getVideoTracks().forEach((t) => (t.enabled = on));
  set({ camOn: on && !!state.stream?.getVideoTracks().length });
}

export async function startScreen(): Promise<boolean> {
  try {
    const screen = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
    screen.getVideoTracks()[0]?.addEventListener("ended", () => set({ screen: null }));
    set({ screen });
    return true;
  } catch {
    return false;
  }
}

export function stopScreen() {
  state.screen?.getTracks().forEach((t) => t.stop());
  set({ screen: null });
}

/** Stops every track so the camera light goes off. */
export function stopMedia() {
  state.stream?.getTracks().forEach((t) => t.stop());
  state.screen?.getTracks().forEach((t) => t.stop());
  set({ stream: null, screen: null });
}

/** Microphone level from 0 to 1, updated about 20 times a second. */
export function useMicLevel(stream: MediaStream | null, on: boolean): number {
  const [level, setLevel] = useState(0);
  useEffect(() => {
    const track = stream?.getAudioTracks()[0];
    if (!track || !on || typeof AudioContext === "undefined") {
      setLevel(0);
      return;
    }
    const ctx = new AudioContext();
    const src = ctx.createMediaStreamSource(new MediaStream([track]));
    const an = ctx.createAnalyser();
    an.fftSize = 512;
    src.connect(an);
    const buf = new Uint8Array(an.fftSize);
    const t = setInterval(() => {
      an.getByteTimeDomainData(buf);
      let sum = 0;
      for (const v of buf) sum += ((v - 128) / 128) ** 2;
      setLevel(Math.min(1, Math.sqrt(sum / buf.length) * 4));
    }, 50);
    return () => {
      clearInterval(t);
      ctx.close();
    };
  }, [stream, on]);
  return level;
}
