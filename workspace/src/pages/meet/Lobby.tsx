import { useEffect } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Avatar } from "../../components/Avatar";
import { Video } from "../../components/Video";
import { useData, useMe } from "../../data/store";
import { PATH_LABEL, pathFor, roomFor } from "../../lib/meet";
import { setCam, setMic, startMedia, stopMedia, useMedia, useMicLevel } from "../../lib/media";

export function Lobby() {
  const { roomId = "" } = useParams();
  const d = useData();
  const me = useMe()!;
  const nav = useNavigate();
  const media = useMedia();
  const room = roomFor(roomId, d, me);
  const level = useMicLevel(media.stream, media.micOn);
  const joined = room.people.filter((p) => p.id !== me.id && p.presence === "online");

  useEffect(() => {
    if (!media.stream) startMedia();
  }, []);

  const hasVideo = !!media.stream?.getVideoTracks().length;

  return (
    <div className="lobby">
      <Link to="/meet" className="back-link" onClick={() => stopMedia()}>‹ Meetings</Link>
      <div className="lobby-grid">
        <div className="preview">
          {hasVideo && media.camOn ? <Video stream={media.stream} mirror label="Your camera preview" /> : (
            <div className="preview-off">
              <Avatar person={me} size={96} />
              <span>{media.starting ? "Starting camera…" : hasVideo ? "Camera is off" : "No camera"}</span>
            </div>
          )}
          <div className="preview-bar">
            <button className={`round${media.micOn ? "" : " off"}`} aria-pressed={!media.micOn} aria-label={media.micOn ? "Mute microphone" : "Unmute microphone"} onClick={() => setMic(!media.micOn)}>
              {media.micOn ? "🎙" : "🔇"}
            </button>
            <button className={`round${media.camOn ? "" : " off"}`} aria-pressed={!media.camOn} aria-label={media.camOn ? "Turn camera off" : "Turn camera on"} disabled={!hasVideo} onClick={() => setCam(!media.camOn)}>
              {media.camOn ? "📷" : "🚫"}
            </button>
          </div>
          <div className="level" role="meter" aria-label="Microphone level" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(level * 100)}>
            <span style={{ width: `${level * 100}%` }} />
          </div>
        </div>

        <div className="card lobby-side">
          <h1>{room.title}</h1>
          <p className="muted">
            {joined.length ? `${joined.map((p) => p.first).join(", ")} ${joined.length === 1 ? "is" : "are"} in the call` : "No one else is here yet"}
          </p>
          {media.error && <p className="err small" role="alert">{media.error} {!media.stream && <button className="link-btn" onClick={() => startMedia()}>Try again</button>}</p>}

          <div className="field">
            <label htmlFor="mic-sel">Microphone</label>
            <select id="mic-sel" className="input" value={media.audioId ?? ""} onChange={(e) => startMedia({ audioId: e.target.value, videoId: media.videoId })} disabled={!media.devices.audio.length}>
              {!media.devices.audio.length && <option value="">No microphone found</option>}
              {media.devices.audio.map((x, i) => <option key={x.deviceId || i} value={x.deviceId}>{x.label || `Microphone ${i + 1}`}</option>)}
            </select>
          </div>
          <div className="field">
            <label htmlFor="cam-sel">Camera</label>
            <select id="cam-sel" className="input" value={media.videoId ?? ""} onChange={(e) => startMedia({ audioId: media.audioId, videoId: e.target.value })} disabled={!media.devices.video.length}>
              {!media.devices.video.length && <option value="">No camera found</option>}
              {media.devices.video.map((x, i) => <option key={x.deviceId || i} value={x.deviceId}>{x.label || `Camera ${i + 1}`}</option>)}
            </select>
          </div>

          <div className="muted small path-note">
            {room.people.length} {room.people.length === 1 ? "person" : "people"} expected · {PATH_LABEL[pathFor(Math.max(room.people.length, 2))]}
          </div>
          <button className="btn primary block" onClick={() => nav(`/meet/${encodeURIComponent(roomId)}/live`)}>Join now</button>
          <p className="muted small" style={{ marginBottom: 0 }}>Preview: other people appear as placeholders until the call servers are connected.</p>
        </div>
      </div>
    </div>
  );
}
