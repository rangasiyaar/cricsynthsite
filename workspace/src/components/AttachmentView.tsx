import { useEffect, useState } from "react";
import type { Attachment } from "../data/types";
import { blobUrl } from "../lib/blobs";
import { fileSize } from "../lib/chat";

/** Shows an attachment: images as a preview, other files as a download link. */
export function AttachmentView({ a }: { a: Attachment }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    if (a.blobId) blobUrl(a.blobId).then((u) => live && setUrl(u));
    return () => { live = false; };
  }, [a.blobId]);

  if (url && a.type.startsWith("image/")) {
    return (
      <a href={url} target="_blank" rel="noopener noreferrer" className="img-attach" title={`${a.name}, ${fileSize(a.size)}`}>
        <img src={url} alt={a.name} loading="lazy" />
      </a>
    );
  }
  const icon = a.type.startsWith("image/") ? "🖼" : a.type === "application/pdf" ? "📄" : "📎";
  return url ? (
    <a href={url} download={a.name} className="file-chip static">{icon} {a.name} <span className="muted">{fileSize(a.size)}</span></a>
  ) : (
    <span className="file-chip static" title="This file isn't stored on this device">{icon} {a.name} <span className="muted">{fileSize(a.size)}</span></span>
  );
}
