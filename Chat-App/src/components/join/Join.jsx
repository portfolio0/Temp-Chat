import { useEffect, useId, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import logo from "../../assets/logo.jpg";
import "./join.css";

const ENDPOINT = import.meta.env.VITE_SOCKET_URL || "http://localhost:4500";
const PRESET_ROOMS = ["General", "Tech", "Design", "Random"];
const SESSION_KEY = "tempchat_session";

const Join = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const nameId = useId();
  const roomId = useId();
  const passcodeId = useId();

  const [name, setName] = useState(location.state?.prefill?.user || "");
  const [room, setRoom] = useState(location.state?.prefill?.room || "General");
  const [passcode, setPasscode] = useState("");
  const [showPasscode, setShowPasscode] = useState(false);
  const [roomStatus, setRoomStatus] = useState({ exists: false, isProtected: false });
  const [error, setError] = useState(location.state?.error || "");
  const [isChecking, setIsChecking] = useState(false);

  useEffect(() => {
    const trimmedRoom = room.trim() || "General";
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(
          `${ENDPOINT}/rooms/status?room=${encodeURIComponent(trimmedRoom)}`,
          { signal: controller.signal }
        );
        if (!res.ok) return;
        const data = await res.json();
        setRoomStatus({
          exists: Boolean(data.exists),
          isProtected: Boolean(data.isProtected),
        });
      } catch {
        // Ignore abort/offline errors during background hint check
      }
    }, 220);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [room]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    const trimmedName = name.trim();
    const trimmedRoom = room.trim() || "General";
    const trimmedPasscode = passcode.trim();

    if (!trimmedName) {
      setError("Please enter your display name to join.");
      return;
    }

    setIsChecking(true);
    try {
      const res = await fetch(
        `${ENDPOINT}/rooms/status?room=${encodeURIComponent(trimmedRoom)}`
      );
      if (res.ok) {
        const data = await res.json();
        if (data.exists && data.isProtected && !trimmedPasscode) {
          setRoomStatus({ exists: true, isProtected: true });
          setError(`Room #${trimmedRoom} is protected. Enter its passcode to join.`);
          setIsChecking(false);
          return;
        }
      }
    } catch {
      // Proceed to Chat page so Socket.IO connection handles server error cleanly
    }

    setIsChecking(false);
    const session = {
      user: trimmedName,
      room: trimmedRoom,
      passcode: trimmedPasscode,
    };
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
    navigate("/chat", { state: session });
  };

  return (
    <main className="join-page">
      <section className="join-card" aria-labelledby="join-heading">
        <div className="join-brand">
          <img src={logo} alt="temp-chat logo" className="join-logo" />
          <div>
            <h1 id="join-heading">temp-chat</h1>
            <p className="join-subtitle">Ephemeral real-time rooms, zero history</p>
          </div>
        </div>

        <form className="join-form" onSubmit={handleSubmit} noValidate>
          <div className="field-group">
            <label htmlFor={nameId}>Display Name</label>
            <input
              id={nameId}
              type="text"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (error) setError("");
              }}
              placeholder="e.g. Alex"
              maxLength={30}
              autoComplete="nickname"
              autoFocus={!location.state?.prefill?.user}
              aria-invalid={Boolean(error)}
            />
          </div>

          <div className="field-group">
            <label htmlFor={roomId}>Room Name</label>
            <input
              id={roomId}
              type="text"
              value={room}
              onChange={(e) => {
                setRoom(e.target.value);
                if (error) setError("");
              }}
              placeholder="General"
              maxLength={30}
            />
            <div className="room-presets" role="group" aria-label="Quick room presets">
              {PRESET_ROOMS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  className={`preset-chip ${room === preset ? "active" : ""}`}
                  onClick={() => {
                    setRoom(preset);
                    if (error) setError("");
                  }}
                >
                  #{preset}
                </button>
              ))}
            </div>
            <p className="field-hint">
              {roomStatus.exists
                ? roomStatus.isProtected
                  ? "This room is active and locked with a passcode."
                  : "This room is currently active and open."
                : "New room — add a passcode below to keep it private."}
            </p>
          </div>

          <div className="field-group">
            <label htmlFor={passcodeId}>
              Room Passcode{" "}
              <span className="label-note">
                {roomStatus.exists && roomStatus.isProtected
                  ? "(required)"
                  : "(optional)"}
              </span>
            </label>
            <div className="passcode-input-wrap">
              <input
                id={passcodeId}
                type={showPasscode ? "text" : "password"}
                value={passcode}
                onChange={(e) => {
                  setPasscode(e.target.value);
                  if (error) setError("");
                }}
                placeholder={
                  roomStatus.exists && roomStatus.isProtected
                    ? "Enter room passcode"
                    : "Set a passcode to lock this room"
                }
                maxLength={64}
                autoComplete="off"
                autoFocus={Boolean(location.state?.error)}
              />
              <button
                type="button"
                className="toggle-passcode-btn"
                onClick={() => setShowPasscode((prev) => !prev)}
                aria-label={showPasscode ? "Hide passcode" : "Show passcode"}
              >
                {showPasscode ? "Hide" : "Show"}
              </button>
            </div>
          </div>

          {error && (
            <p className="join-error" role="alert">
              {error}
            </p>
          )}

          <button type="submit" className="join-btn" disabled={isChecking}>
            {isChecking
              ? "Checking room..."
              : roomStatus.exists
              ? "Join Room"
              : "Create & Join Room"}
          </button>
        </form>
      </section>
    </main>
  );
};

export default Join;
