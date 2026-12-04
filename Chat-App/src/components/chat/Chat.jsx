import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { io } from "socket.io-client";
import logo from "../../assets/logo.jpg";
import { formatDuration, formatFileSize } from "../../utils/format";
import Message from "../message/Message";
import "./chat.css";

const ENDPOINT = import.meta.env.VITE_SOCKET_URL || "http://localhost:4500";
const SESSION_KEY = "tempchat_session";
const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;
const PREVIEWABLE_IMAGE_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
]);

function getStoredSession() {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function formatTypingLabel(names) {
  if (names.length === 0) return "";
  if (names.length === 1) return `${names[0]} is typing...`;
  if (names.length === 2) return `${names[0]} and ${names[1]} are typing...`;
  return `${names[0]} and ${names.length - 1} others are typing...`;
}

function pickSupportedAudioMimeType() {
  if (typeof MediaRecorder === "undefined") return "";
  const candidates = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/mp4",
    "audio/ogg;codecs=opus",
    "audio/ogg",
  ];
  return candidates.find((type) => MediaRecorder.isTypeSupported(type)) || "";
}

const Chat = () => {
  const location = useLocation();
  const navigate = useNavigate();

  const session = location.state?.user
    ? location.state
    : getStoredSession();
  const user = session?.user?.trim() || "";
  const room = session?.room?.trim() || "General";
  const passcode = session?.passcode?.trim() || "";

  const [socketId, setSocketId] = useState("");
  const [status, setStatus] = useState("connecting");
  const [isRoomProtected, setIsRoomProtected] = useState(false);
  const [messages, setMessages] = useState([]);
  const [roomUsers, setRoomUsers] = useState([]);
  const [typingMap, setTypingMap] = useState({});
  const [draft, setDraft] = useState("");
  const [showUsers, setShowUsers] = useState(false);

  const [pendingAttachment, setPendingAttachment] = useState(null);
  const [isSending, setIsSending] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [actionError, setActionError] = useState("");

  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [previewAttachment, setPreviewAttachment] = useState(null);
  const [previewUrl, setPreviewUrl] = useState("");

  const socketRef = useRef(null);
  const typingTimeoutRef = useRef(null);
  const messagesEndRef = useRef(null);
  const fileInputRef = useRef(null);

  const mediaRecorderRef = useRef(null);
  const mediaStreamRef = useRef(null);
  const audioChunksRef = useRef([]);
  const recordingTimerRef = useRef(null);
  const discardRecordingRef = useRef(false);

  const clearPendingAttachment = useCallback(() => {
    setPendingAttachment((prev) => {
      if (prev?.previewUrl) URL.revokeObjectURL(prev.previewUrl);
      return null;
    });
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  }, []);

  const stopMediaTracks = useCallback(() => {
    clearInterval(recordingTimerRef.current);
    recordingTimerRef.current = null;
    if (mediaStreamRef.current) {
      for (const track of mediaStreamRef.current.getTracks()) {
        track.stop();
      }
      mediaStreamRef.current = null;
    }
    mediaRecorderRef.current = null;
    setIsRecording(false);
    setRecordingSeconds(0);
  }, []);

  useEffect(() => {
    if (!user) {
      navigate("/", { replace: true });
      return;
    }

    const socket = io(ENDPOINT, {
      transports: ["websocket", "polling"],
    });
    socketRef.current = socket;

    const handleConnect = () => {
      setSocketId(socket.id || "");
      socket.emit("join", { user, room, passcode }, (response) => {
        if (response?.ok) {
          setSocketId(response.id || socket.id || "");
          setIsRoomProtected(Boolean(response.isProtected));
          setStatus("connected");
          return;
        }

        sessionStorage.removeItem(SESSION_KEY);
        navigate("/", {
          replace: true,
          state: {
            error: response?.error || "Unable to join room.",
            prefill: { user, room },
          },
        });
      });
    };

    const handleDisconnect = () => {
      setStatus("disconnected");
    };

    const handleConnectError = () => {
      setStatus("error");
    };

    const handleMessage = (incoming) => {
      setMessages((prev) => [...prev, incoming]);
    };

    const handleRoomData = (data) => {
      if (typeof data?.isProtected === "boolean") {
        setIsRoomProtected(data.isProtected);
      }
      if (Array.isArray(data?.users)) {
        setRoomUsers(data.users);
      }
    };

    const handleUserTyping = ({ id, user: typingUser, isTyping }) => {
      if (!id) return;
      setTypingMap((prev) => {
        if (!isTyping) {
          if (!(id in prev)) return prev;
          const next = { ...prev };
          delete next[id];
          return next;
        }
        return { ...prev, [id]: typingUser };
      });
    };

    socket.on("connect", handleConnect);
    socket.on("disconnect", handleDisconnect);
    socket.on("connect_error", handleConnectError);
    socket.on("message", handleMessage);
    socket.on("roomData", handleRoomData);
    socket.on("userTyping", handleUserTyping);

    return () => {
      clearTimeout(typingTimeoutRef.current);
      discardRecordingRef.current = true;
      if (mediaRecorderRef.current?.state === "recording") {
        mediaRecorderRef.current.stop();
      }
      stopMediaTracks();
      socket.off("connect", handleConnect);
      socket.off("disconnect", handleDisconnect);
      socket.off("connect_error", handleConnectError);
      socket.off("message", handleMessage);
      socket.off("roomData", handleRoomData);
      socket.off("userTyping", handleUserTyping);
      socket.disconnect();
      socketRef.current = null;
    };
  }, [user, room, passcode, navigate, stopMediaTracks]);

  useEffect(() => {
    return () => {
      if (pendingAttachment?.previewUrl) {
        URL.revokeObjectURL(pendingAttachment.previewUrl);
      }
    };
  }, [pendingAttachment]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  useEffect(() => {
    if (status !== "connected") return;

    const handleBeforeUnload = (e) => {
      e.preventDefault();
      e.returnValue = "";
    };

    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload);
    };
  }, [status]);

  useEffect(() => {
    if (!previewAttachment?.data) {
      setPreviewUrl("");
      return;
    }

    const blob = new Blob([previewAttachment.data], {
      type: previewAttachment.mimeType || "image/png",
    });
    const url = URL.createObjectURL(blob);
    setPreviewUrl(url);

    const handleKeyDown = (e) => {
      if (e.key === "Escape") {
        setPreviewAttachment(null);
      }
    };
    window.addEventListener("keydown", handleKeyDown);

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      URL.revokeObjectURL(url);
    };
  }, [previewAttachment]);

  const emitTyping = (isTyping) => {
    socketRef.current?.emit("typing", { isTyping });
  };

  const selectFile = (file) => {
    if (!file) return;
    setActionError("");

    if (file.size === 0) {
      setActionError("Selected file is empty.");
      return;
    }

    if (file.size > MAX_ATTACHMENT_BYTES) {
      setActionError(
        `"${file.name}" is ${formatFileSize(file.size)}. Maximum file size is 5 MB.`
      );
      return;
    }

    const mimeType = file.type || "application/octet-stream";
    const previewUrl = PREVIEWABLE_IMAGE_TYPES.has(mimeType)
      ? URL.createObjectURL(file)
      : "";

    setPendingAttachment((prev) => {
      if (prev?.previewUrl) URL.revokeObjectURL(prev.previewUrl);
      return {
        file,
        name: file.name,
        mimeType,
        size: file.size,
        previewUrl,
      };
    });
  };

  const emitMessageWithPayload = (text, attachmentPayload, onSuccess) => {
    if (!socketRef.current?.connected) return;
    setIsSending(true);
    setActionError("");

    socketRef.current.emit(
      "sendMessage",
      { text, attachment: attachmentPayload },
      (ack) => {
        setIsSending(false);
        if (ack?.ok) {
          onSuccess?.();
        } else {
          setActionError(ack?.error || "Failed to send message.");
        }
      }
    );
  };

  const handleInputChange = (e) => {
    const value = e.target.value;
    setDraft(value);

    if (!socketRef.current?.connected) return;

    emitTyping(Boolean(value.trim()));
    clearTimeout(typingTimeoutRef.current);

    if (value.trim()) {
      typingTimeoutRef.current = setTimeout(() => {
        emitTyping(false);
      }, 1400);
    }
  };

  const handleSend = async (e) => {
    e.preventDefault();
    const trimmed = draft.trim();
    if ((!trimmed && !pendingAttachment) || !socketRef.current?.connected || isSending) {
      return;
    }

    clearTimeout(typingTimeoutRef.current);
    emitTyping(false);

    if (pendingAttachment) {
      try {
        const buffer = await pendingAttachment.file.arrayBuffer();
        emitMessageWithPayload(
          trimmed,
          {
            name: pendingAttachment.name,
            mimeType: pendingAttachment.mimeType,
            size: pendingAttachment.size,
            data: buffer,
          },
          () => {
            setDraft("");
            clearPendingAttachment();
          }
        );
      } catch {
        setIsSending(false);
        setActionError("Could not read the selected file.");
      }
      return;
    }

    emitMessageWithPayload(trimmed, null, () => setDraft(""));
  };

  const handlePaste = (e) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of items) {
      if (item.kind === "file") {
        const file = item.getAsFile();
        if (file) {
          e.preventDefault();
          selectFile(file);
          break;
        }
      }
    }
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer?.files?.[0];
    if (file) selectFile(file);
  };

  const startRecording = async () => {
    if (status !== "connected" || isRecording) return;
    setActionError("");

    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setActionError("Voice recording is not supported in this browser.");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = pickSupportedAudioMimeType();
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      mediaStreamRef.current = stream;
      mediaRecorderRef.current = recorder;
      audioChunksRef.current = [];
      discardRecordingRef.current = false;

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          audioChunksRef.current.push(event.data);
        }
      };

      recorder.onstop = async () => {
        const shouldDiscard = discardRecordingRef.current;
        const resolvedMime = recorder.mimeType || mimeType || "audio/webm";
        const chunks = audioChunksRef.current;
        audioChunksRef.current = [];
        stopMediaTracks();

        if (shouldDiscard || chunks.length === 0) return;

        const blob = new Blob(chunks, { type: resolvedMime });
        if (blob.size > MAX_ATTACHMENT_BYTES) {
          setActionError("Voice note exceeds the 5 MB limit.");
          return;
        }

        const ext = resolvedMime.includes("mp4")
          ? "m4a"
          : resolvedMime.includes("ogg")
          ? "ogg"
          : "webm";

        try {
          const buffer = await blob.arrayBuffer();
          emitMessageWithPayload("", {
            name: `voice-note-${Date.now()}.${ext}`,
            mimeType: resolvedMime,
            size: blob.size,
            data: buffer,
          });
        } catch {
          setActionError("Could not process recorded voice note.");
        }
      };

      recorder.start(250);
      setIsRecording(true);
      setRecordingSeconds(0);
      recordingTimerRef.current = setInterval(() => {
        setRecordingSeconds((prev) => prev + 1);
      }, 1000);
    } catch {
      stopMediaTracks();
      setActionError("Microphone access denied or unavailable.");
    }
  };

  const stopRecording = (discard = false) => {
    discardRecordingRef.current = discard;
    if (mediaRecorderRef.current?.state === "recording") {
      mediaRecorderRef.current.stop();
    } else {
      stopMediaTracks();
    }
  };

  const handleLeave = () => {
    sessionStorage.removeItem(SESSION_KEY);
    navigate("/", { replace: true });
  };

  if (!user) return null;

  const typingNames = Object.values(typingMap);
  const typingLabel = formatTypingLabel(typingNames);
  const canSend =
    status === "connected" &&
    !isSending &&
    (Boolean(draft.trim()) || Boolean(pendingAttachment));

  return (
    <main className="chat-page">
      <div className="chat-shell">
        {showUsers && (
          <div
            className="sidebar-backdrop"
            onClick={() => setShowUsers(false)}
            aria-hidden="true"
          />
        )}

        <aside className={`users-sidebar ${showUsers ? "open" : ""}`}>
          <div className="sidebar-header">
            <img src={logo} alt="temp-chat logo" className="sidebar-logo" />
            <div>
              <h2>temp-chat</h2>
              <span className="room-pill">#{room}</span>
            </div>
            <button
              type="button"
              className="sidebar-close-btn"
              onClick={() => setShowUsers(false)}
              aria-label="Close online users panel"
            >
              ✕
            </button>
          </div>

          <div className="sidebar-section">
            <h3>Online ({roomUsers.length})</h3>
            <ul className="users-list">
              {roomUsers.map((member) => (
                <li key={member.id} className="user-item">
                  <span className="user-avatar" aria-hidden="true">
                    {member.name.charAt(0).toUpperCase()}
                    <span className="status-dot" />
                  </span>
                  <span className="user-name">
                    {member.name}
                    {member.id === socketId ? " (you)" : ""}
                  </span>
                </li>
              ))}
            </ul>
          </div>

          <div className="sidebar-footer">
            <button
              type="button"
              className="sidebar-leave-btn"
              onClick={handleLeave}
            >
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                <polyline points="16 17 21 12 16 7" />
                <line x1="21" y1="12" x2="9" y2="12" />
              </svg>
              Leave Room
            </button>
          </div>
        </aside>

        <section
          className={`chat-main ${isDragging ? "dragging" : ""}`}
          aria-label="Chat conversation"
          onDragOver={(e) => {
            e.preventDefault();
            if (!isDragging) setIsDragging(true);
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget)) {
              setIsDragging(false);
            }
          }}
          onDrop={handleDrop}
        >
          {isDragging && (
            <div className="drop-overlay" aria-hidden="true">
              Drop file or image to attach (max 5 MB)
            </div>
          )}

          <header className="chat-header">
            <div className="chat-header-left">
              <button
                type="button"
                className="hamburger-btn"
                onClick={() => setShowUsers((prev) => !prev)}
                aria-expanded={showUsers}
                aria-label="Open room menu"
              >
                <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                  <line x1="4" y1="7" x2="20" y2="7" />
                  <line x1="4" y1="12" x2="20" y2="12" />
                  <line x1="4" y1="17" x2="20" y2="17" />
                </svg>
              </button>
            </div>

            <div className="chat-header-center">
              <div className="chat-title-row">
                <h1 className="chat-room-title">#{room}</h1>
                {isRoomProtected && (
                  <span className="room-lock-badge" title="Passcode protected room" aria-label="Passcode protected">
                    <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                      <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                    </svg>
                    <span className="lock-badge-text">Protected</span>
                  </span>
                )}
              </div>
              <p className="connection-label">
                <span className={`conn-dot ${status}`} aria-hidden="true" />
                <span className="connection-text">
                  {status === "connected"
                    ? `Signed in as ${user}`
                    : status === "connecting"
                    ? "Connecting..."
                    : "Reconnecting..."}
                </span>
              </p>
            </div>

            <div className="chat-header-right">
              <button
                type="button"
                className="mobile-online-pill"
                onClick={() => setShowUsers(true)}
                aria-label={`${roomUsers.length} users online. Open users list`}
              >
                <span className="online-pill-dot" aria-hidden="true" />
                <span>{roomUsers.length}</span>
              </button>
              <button type="button" className="leave-btn" onClick={handleLeave}>
                Leave Room
              </button>
            </div>
          </header>

          {status === "error" && (
            <div className="connection-banner" role="alert">
              Cannot reach the chat server at <code>{ENDPOINT}</code>. Make sure
              the backend server is running.
            </div>
          )}

          {actionError && (
            <div className="connection-banner action-error" role="alert">
              <span>{actionError}</span>
              <button
                type="button"
                className="banner-dismiss-btn"
                onClick={() => setActionError("")}
                aria-label="Dismiss error"
              >
                ✕
              </button>
            </div>
          )}

          <div className="chat-messages" aria-live="polite">
            {messages.length === 0 ? (
              <div className="empty-state">
                No messages yet. Say hello, attach a file, or send a voice note
                to #{room}!
              </div>
            ) : (
              messages.map((msg) => (
                <Message
                  key={msg.id}
                  message={msg}
                  isOwn={Boolean(socketId && msg.senderId === socketId)}
                  onPreviewImage={setPreviewAttachment}
                />
              ))
            )}
            <div ref={messagesEndRef} />
          </div>

          <div className="typing-bar" aria-live="polite">
            {typingLabel}
          </div>

          {pendingAttachment && (
            <div className="pending-attachment-bar">
              {pendingAttachment.previewUrl ? (
                <img
                  src={pendingAttachment.previewUrl}
                  alt={pendingAttachment.name}
                  className="pending-thumb"
                />
              ) : (
                <span className="pending-file-badge">FILE</span>
              )}
              <div className="pending-meta">
                <span className="pending-name">{pendingAttachment.name}</span>
                <span className="pending-size">
                  {formatFileSize(pendingAttachment.size)}
                </span>
              </div>
              <button
                type="button"
                className="pending-remove-btn"
                onClick={clearPendingAttachment}
                aria-label="Remove attachment"
              >
                ✕
              </button>
            </div>
          )}

          {isRecording ? (
            <div className="recording-bar">
              <div className="recording-status">
                <span className="rec-pulse" aria-hidden="true" />
                <span>Recording voice note · {formatDuration(recordingSeconds)}</span>
              </div>
              <div className="recording-actions">
                <button
                  type="button"
                  className="rec-cancel-btn"
                  onClick={() => stopRecording(true)}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="send-btn"
                  onClick={() => stopRecording(false)}
                >
                  Send Voice
                </button>
              </div>
            </div>
          ) : (
            <form className="chat-input-bar" onSubmit={handleSend}>
              <input
                ref={fileInputRef}
                type="file"
                className="hidden-file-input"
                onChange={(e) => selectFile(e.target.files?.[0])}
                aria-hidden="true"
                tabIndex={-1}
              />
              <button
                type="button"
                className="icon-btn"
                onClick={() => fileInputRef.current?.click()}
                disabled={status !== "connected" || isSending}
                title="Attach file or image (max 5 MB)"
                aria-label="Attach file"
              >
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48" />
                </svg>
              </button>

              <button
                type="button"
                className="icon-btn"
                onClick={startRecording}
                disabled={status !== "connected" || isSending}
                title="Record voice message"
                aria-label="Record voice message"
              >
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" />
                  <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
                  <line x1="12" y1="19" x2="12" y2="23" />
                  <line x1="8" y1="23" x2="16" y2="23" />
                </svg>
              </button>

              <input
                type="text"
                className="chat-input"
                value={draft}
                onChange={handleInputChange}
                onPaste={handlePaste}
                onBlur={() => emitTyping(false)}
                placeholder={
                  status === "connected"
                    ? pendingAttachment
                      ? "Add a caption (optional)..."
                      : `Message #${room}...`
                    : "Waiting for connection..."
                }
                maxLength={2000}
                disabled={status !== "connected"}
                aria-label="Message input"
              />
              <button type="submit" className="send-btn" disabled={!canSend}>
                {isSending ? "Sending..." : "Send"}
              </button>
            </form>
          )}
        </section>
      </div>

      {previewAttachment && previewUrl && (
        <div
          className="image-lightbox"
          role="dialog"
          aria-modal="true"
          aria-label={`Preview of ${previewAttachment.name}`}
          onClick={() => setPreviewAttachment(null)}
        >
          <div
            className="image-lightbox-inner"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="image-lightbox-bar">
              <div className="image-lightbox-meta">
                <span className="image-lightbox-name">
                  {previewAttachment.name}
                </span>
                <span className="image-lightbox-size">
                  {formatFileSize(previewAttachment.size)}
                </span>
              </div>
              <div className="image-lightbox-actions">
                <a
                  href={previewUrl}
                  download={previewAttachment.name}
                  className="lightbox-download-btn"
                >
                  Download
                </a>
                <button
                  type="button"
                  className="lightbox-close-btn"
                  onClick={() => setPreviewAttachment(null)}
                  aria-label="Close image preview"
                >
                  ✕
                </button>
              </div>
            </div>
            <img
              src={previewUrl}
              alt={previewAttachment.name}
              className="image-lightbox-img"
            />
          </div>
        </div>
      )}
    </main>
  );
};

export default Chat;
