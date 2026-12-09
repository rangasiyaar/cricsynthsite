import { useEffect, useRef } from "react";

/** A muted video element bound to a stream. Local previews are mirrored like a mirror. */
export function Video({ stream, mirror = false, label }: { stream: MediaStream | null; mirror?: boolean; label: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (ref.current && ref.current.srcObject !== stream) ref.current.srcObject = stream;
  }, [stream]);
  return <video ref={ref} className={`video${mirror ? " mirror" : ""}`} autoPlay playsInline muted aria-label={label} />;
}
