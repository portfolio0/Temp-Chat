import { useEffect, useState } from "react";
import { formatFileSize, formatTime } from "../../utils/format";
import "./message.css";

const SAFE_IMAGE_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
]);

const Message = ({ message, isOwn, onPreviewImage }) => {
  const timeLabel = formatTime(message.timestamp);
  const attachment = message.attachment;
  const [blobUrl, setBlobUrl] = useState("");

  useEffect(() => {
    if (!attachment?.data) {
      setBlobUrl("");
      return;
    }

    const blob = new Blob([attachment.data], {
      type: attachment.mimeType || "application/octet-stream",
    });
    const url = URL.createObjectURL(blob);
    setBlobUrl(url);

    return () => {
      URL.revokeObjectURL(url);
    };
  }, [attachment]);

  if (message.type === "system") {
    return (
      <div className="message-system" role="status">
        <span>{message.text}</span>
        {timeLabel && (
          <time dateTime={new Date(message.timestamp).toISOString()}>
            {timeLabel}
          </time>
        )}
      </div>
    );
  }

  const mimeType = attachment?.mimeType || "";
  const isImage = SAFE_IMAGE_TYPES.has(mimeType);
  const isAudio = mimeType.startsWith("audio/");

  if (isImage && blobUrl) {
    return (
      <article className={`message-row ${isOwn ? "own" : "other"}`}>
        <div className="message-image-group">
          <header className="message-image-meta">
            <span className="message-author">{isOwn ? "You" : message.user}</span>
            {timeLabel && (
              <time
                className="message-time"
                dateTime={new Date(message.timestamp).toISOString()}
              >
                {timeLabel}
              </time>
            )}
          </header>

          <button
            type="button"
            className="attachment-image-btn"
            onClick={() => onPreviewImage?.(attachment)}
            aria-label={`Preview ${attachment.name}`}
          >
            <img
              src={blobUrl}
              alt={attachment.name}
              className="attachment-image"
            />
          </button>

          {message.text && (
            <div className="message-bubble message-image-caption-bubble">
              <p className="message-text">{message.text}</p>
            </div>
          )}
        </div>
      </article>
    );
  }

  return (
    <article className={`message-row ${isOwn ? "own" : "other"}`}>
      <div className="message-bubble">
        <header className="message-meta">
          <span className="message-author">{isOwn ? "You" : message.user}</span>
          {timeLabel && (
            <time
              className="message-time"
              dateTime={new Date(message.timestamp).toISOString()}
            >
              {timeLabel}
            </time>
          )}
        </header>

        {attachment && blobUrl && (
          <div className="message-attachment">
            {isAudio ? (
              <div className="attachment-audio-wrap">
                <audio
                  controls
                  preload="metadata"
                  src={blobUrl}
                  className="attachment-audio"
                />
                <div className="attachment-audio-meta">
                  <span>Voice message · {formatFileSize(attachment.size)}</span>
                  <a href={blobUrl} download={attachment.name}>
                    Save
                  </a>
                </div>
              </div>
            ) : (
              <a
                href={blobUrl}
                download={attachment.name}
                className="attachment-file-card"
              >
                <span className="file-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                    <polyline points="14 2 14 8 20 8" />
                  </svg>
                </span>
                <span className="file-details">
                  <span className="file-name">{attachment.name}</span>
                  <span className="file-size">{formatFileSize(attachment.size)}</span>
                </span>
                <span className="file-download-label">Download</span>
              </a>
            )}
          </div>
        )}

        {message.text && <p className="message-text">{message.text}</p>}
      </div>
    </article>
  );
};

export default Message;
