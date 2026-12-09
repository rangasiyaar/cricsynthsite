import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Avatar } from "../../components/Avatar";
import { Video } from "../../components/Video";
import { useData, useMe } from "../../data/store";
import type { Person } from "../../data/types";
import { PATH_LABEL, elapsed, mbPerMinute, pathFor, roomFor } from "../../lib/meet";
import { setCam, setMic, startMedia, startScreen, stopMedia, stopScreen, useMedia, useMicLevel } from "../../lib/media";
import { useNow } from "../../lib/useNow";

export function Call() {
  const { roomId = "" } = useParams();
  const d = useData();
  const me = useMe()!;
  const nav = useNavigate();
  const media = useMedia();
  const now = useNow(1000);
  const [joinedAt] = useState(() => Date.now());
  const [hand, setHand] = useState(false);
  const [panel, setPanel] = useState<null | "people" | "info">(null);
  const room = roomFor(roomId, d, me);
  const level = useMicLevel(media.stream, media.micOn);

  // In the preview, colleagues who are online appear as joined placeholders.
  const inCall: Person[] = [me, ...room.people.filter((p) => p.id !== me.id && p.presence === "online")];
  const waiting = room.people.filter((p) => p.id !== me.id && p.presence !== "online");
  const others = inCall.slice(1);
  // Sample "speaking" highlight that moves between placeholders, so the layout can be judged.
  const speaker = others.length ? others[Math.floor(now.getTime() / 4000) % others.length].id : null;
  const path = pathFor(inCall.length);

  useEffect(() => {
    if (!media.stream) startMedia();
  }, []);
  useEffect(() => () => stopMedia(), []);

  const leave = () => {
    stopMedia();
    nav(room.meeting?.channelId ? `/chat/${room.meeting.channelId}` : roomId.startsWith("c:") ? `/chat/${roomId.slice(2)}` : "/meet");
  };

  const hasVideo = !!media.stream?.getVideoTracks().length;
  const cols = inCall.length <= 1 ? 1 : inCall.length <= 4 ? 2 : inCall.length <= 9 ? 3 : 4;

  return (
    <div className="call">
      <header className="call-head">
        <div className="grow">
          <h1>{room.title}</h1>
          <div className="call-meta">
            <span className="rec-dot" aria-hidden="true" /> {elapsed(now.getTime() - joinedAt)} · {inCall.length} in call
            <button className="chip path-chip" onClick={() => setPanel(panel === "info" ? null : "info")} aria-expanded={panel === "info"}>{PATH_LABEL[path]}</button>
          </div>
        </div>
      </header>

      <div className="call-body">
        <div className={`stage${media.screen ? " sharing" : ""}`}>
          {media.screen && (
            <div className="tile screen-tile">
              <Video stream={media.screen} label="Your shared screen" />
              <span className="tile-name">You are sharing your screen</span>
            </div>
          )}
          <div className="tiles" style={{ gridTemplateColumns: media.screen ? undefined : `repeat(${cols}, minmax(0, 1fr))` }}>
            <div className={`tile${media.micOn && level > 0.08 ? " speaking" : ""}`}>
              {hasVideo && media.camOn ? <Video stream={media.stream} mirror label="Your camera" /> : <div className="tile-off"><Avatar person={me} size={72} /></div>}
              <span className="tile-name">{media.micOn ? "" : "🔇 "}You{hand && " ✋"}</span>
            </div>
            {others.map((p) => (
              <div key={p.id} className={`tile${speaker === p.id ? " speaking" : ""}`}>
                <div className="tile-off"><Avatar person={p} size={72} /></div>
                <span className="tile-name">{p.name}</span>
              </div>
            ))}
          </div>
        </div>

        {panel && (
          <aside className="call-panel" aria-label={panel === "people" ? "People in the call" : "About this call"}>
            <div className="row-gap" style={{ justifyContent: "space-between" }}>
              <h2>{panel === "people" ? "People" : "About this call"}</h2>
              <button className="icon-btn" style={{ width: 36, height: 36 }} aria-label="Close panel" onClick={() => setPanel(null)}>✕</button>
            </div>
            {panel === "people" ? (
              <>
                <div className="sec-title">In the call · {inCall.length}</div>
                {inCall.map((p) => <div key={p.id} className="who"><Avatar person={p} size={28} /> {p.id === me.id ? "You" : p.name}{p.id === me.id && hand && " ✋"}</div>)}
                {waiting.length > 0 && <>
                  <div className="sec-title" style={{ marginTop: 14 }}>Invited · {waiting.length}</div>
                  {waiting.map((p) => <div key={p.id} className="who muted"><Avatar person={p} size={28} /> {p.name}</div>)}
                </>}
              </>
            ) : (
              <div className="small">
                <p><b>{PATH_LABEL[path]}.</b> {path === "direct"
                  ? "Calls of up to 4 people connect browser to browser, so audio and video don't pass through a server."
                  : `Calls of 5 or more go through the call server. Each person receives about ${mbPerMinute().toFixed(0)} MB a minute at standard quality, counted against the monthly allowance.`}</p>
                <p className="muted">If the monthly allowance runs low, video drops to a smaller size first, then to audio only, so calls keep working.</p>
                <p className="muted">This is a preview. Calls connect to other people once the call servers are wired.</p>
              </div>
            )}
          </aside>
        )}
      </div>

      <footer className="call-bar" role="toolbar" aria-label="Call controls">
        <button className={`round${media.micOn ? "" : " off"}`} aria-pressed={!media.micOn} aria-label={media.micOn ? "Mute" : "Unmute"} onClick={() => setMic(!media.micOn)}>
          {media.micOn ? "🎙" : "🔇"}<span>{media.micOn ? "Mute" : "Unmute"}</span>
        </button>
        <button className={`round${media.camOn ? "" : " off"}`} aria-pressed={!media.camOn} aria-label={media.camOn ? "Stop video" : "Start video"} disabled={!hasVideo} onClick={() => setCam(!media.camOn)}>
          {media.camOn ? "📷" : "🚫"}<span>{media.camOn ? "Video" : "No video"}</span>
        </button>
        <button className={`round${media.screen ? " on" : ""}`} aria-pressed={!!media.screen} aria-label={media.screen ? "Stop sharing" : "Share screen"} onClick={() => (media.screen ? stopScreen() : startScreen())}>
          🖥<span>{media.screen ? "Stop share" : "Share"}</span>
        </button>
        <button className={`round${hand ? " on" : ""}`} aria-pressed={hand} aria-label={hand ? "Lower hand" : "Raise hand"} onClick={() => setHand(!hand)}>
          ✋<span>{hand ? "Lower" : "Raise"}</span>
        </button>
        <button className={`round${panel === "people" ? " on" : ""}`} aria-pressed={panel === "people"} aria-label="People" onClick={() => setPanel(panel === "people" ? null : "people")}>
          👥<span>People</span>
        </button>
        <button className="round leave" aria-label="Leave call" onClick={leave}>📞<span>Leave</span></button>
      </footer>
    </div>
  );
}
