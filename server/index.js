const http = require("http");
const crypto = require("crypto");
const express = require("express");
const cors = require("cors");
const { Server } = require("socket.io");

const app = express();
const port = process.env.PORT || 4500;
const clientOrigin = process.env.CLIENT_ORIGIN || "*";
const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024; // 5 MB
const MAX_FAILED_PASSCODE_ATTEMPTS = 5;
const PASSCODE_LOCKOUT_MS = 10 * 1000;

app.use(cors({ origin: clientOrigin }));

app.get("/", (_req, res) => {
  res.json({ status: "ok", message: "temp-chat server is running" });
});

const server = http.createServer(app);

const io = new Server(server, {
  maxHttpBufferSize: 8 * 1024 * 1024, // 8 MB buffer for up to 5 MB files + metadata
  cors: {
    origin: clientOrigin,
    methods: ["GET", "POST"],
  },
});

/** @type {Map<string, { id: string, name: string, room: string }>} */
const users = new Map();

/** @type {Map<string, { hasPasscode: boolean, salt: string | null, hash: Buffer | null }>} */
const rooms = new Map();

function sanitizeInput(value, maxLength) {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, maxLength);
}

function hashPasscode(passcode, salt) {
  return crypto.scryptSync(passcode, salt, 32);
}

function createRoomRecord(passcode) {
  if (!passcode) {
    return { hasPasscode: false, salt: null, hash: null };
  }
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = hashPasscode(passcode, salt);
  return { hasPasscode: true, salt, hash };
}

function verifyRoomPasscode(passcode, roomRecord) {
  if (!roomRecord?.hasPasscode) return true;
  if (!passcode) return false;
  const candidate = hashPasscode(passcode, roomRecord.salt);
  return (
    candidate.length === roomRecord.hash.length &&
    crypto.timingSafeEqual(candidate, roomRecord.hash)
  );
}

function validateAttachment(raw) {
  if (!raw || typeof raw !== "object") {
    return { valid: false, error: "Invalid attachment payload." };
  }

  const name = sanitizeInput(raw.name, 120) || "attachment";
  const mimeType =
    sanitizeInput(raw.mimeType, 100) || "application/octet-stream";

  let buffer = null;
  if (Buffer.isBuffer(raw.data)) {
    buffer = raw.data;
  } else if (raw.data instanceof ArrayBuffer) {
    buffer = Buffer.from(raw.data);
  } else if (ArrayBuffer.isView(raw.data)) {
    buffer = Buffer.from(raw.data.buffer, raw.data.byteOffset, raw.data.byteLength);
  }

  if (!buffer || buffer.byteLength === 0) {
    return { valid: false, error: "Attachment is empty." };
  }

  if (buffer.byteLength > MAX_ATTACHMENT_BYTES) {
    return { valid: false, error: "Attachment exceeds the 5 MB limit." };
  }

  return {
    valid: true,
    attachment: {
      name,
      mimeType,
      size: buffer.byteLength,
      data: buffer,
    },
  };
}

function getRoomUsers(room) {
  const list = [];
  for (const member of users.values()) {
    if (member.room === room) {
      list.push({ id: member.id, name: member.name });
    }
  }
  return list;
}

function createSystemMessage(text) {
  return {
    id: crypto.randomUUID(),
    type: "system",
    user: "System",
    text,
    timestamp: Date.now(),
  };
}

function emitRoomData(room) {
  const roomUsers = getRoomUsers(room);
  const roomRecord = rooms.get(room);

  if (roomUsers.length === 0) {
    rooms.delete(room);
    return;
  }

  io.to(room).emit("roomData", {
    room,
    isProtected: Boolean(roomRecord?.hasPasscode),
    users: roomUsers,
  });
}

function leaveCurrentRoom(socket) {
  const previous = users.get(socket.id);
  if (!previous) return;

  socket.leave(previous.room);
  users.delete(socket.id);
  socket.to(previous.room).emit("userTyping", {
    id: socket.id,
    user: previous.name,
    isTyping: false,
  });
  io.to(previous.room).emit(
    "message",
    createSystemMessage(`${previous.name} left the room`)
  );
  emitRoomData(previous.room);
}

app.get("/rooms/status", (req, res) => {
  const room = sanitizeInput(req.query.room, 30) || "General";
  const record = rooms.get(room);
  res.json({
    room,
    exists: Boolean(record),
    isProtected: Boolean(record?.hasPasscode),
  });
});

io.on("connection", (socket) => {
  let failedAttempts = 0;
  let lockedUntil = 0;

  socket.on("join", (payload = {}, callback) => {
    if (Date.now() < lockedUntil) {
      callback?.({
        ok: false,
        code: "RATE_LIMITED",
        error: "Too many incorrect passcode attempts. Please wait a few seconds.",
      });
      return;
    }

    const name = sanitizeInput(payload.user, 30);
    const room = sanitizeInput(payload.room, 30) || "General";
    const passcode = sanitizeInput(payload.passcode, 64);

    if (!name) {
      callback?.({ ok: false, code: "INVALID_NAME", error: "Username is required." });
      return;
    }

    let roomRecord = rooms.get(room);
    if (roomRecord) {
      if (roomRecord.hasPasscode && !passcode) {
        callback?.({
          ok: false,
          code: "PASSCODE_REQUIRED",
          error: `Room #${room} is protected. Enter its passcode to join.`,
        });
        return;
      }

      if (!verifyRoomPasscode(passcode, roomRecord)) {
        failedAttempts += 1;
        if (failedAttempts >= MAX_FAILED_PASSCODE_ATTEMPTS) {
          lockedUntil = Date.now() + PASSCODE_LOCKOUT_MS;
          failedAttempts = 0;
        }
        callback?.({
          ok: false,
          code: "INVALID_PASSCODE",
          error: `Incorrect passcode for #${room}.`,
        });
        return;
      }
    } else {
      roomRecord = createRoomRecord(passcode);
      rooms.set(room, roomRecord);
    }

    failedAttempts = 0;
    lockedUntil = 0;

    const previous = users.get(socket.id);
    if (previous && previous.room !== room) {
      leaveCurrentRoom(socket);
    } else if (previous && previous.room === room) {
      users.delete(socket.id);
    }

    const currentUser = { id: socket.id, name, room };
    users.set(socket.id, currentUser);
    socket.join(room);

    socket.emit(
      "message",
      createSystemMessage(
        `Welcome to #${room}, ${name}! Messages are temporary and clear if you reload.`
      )
    );
    socket
      .to(room)
      .emit("message", createSystemMessage(`${name} joined the room`));

    emitRoomData(room);

    callback?.({
      ok: true,
      id: socket.id,
      user: name,
      room,
      isProtected: roomRecord.hasPasscode,
    });
  });

  socket.on("sendMessage", (payload = {}, callback) => {
    const sender = users.get(socket.id);
    if (!sender) {
      callback?.({ ok: false, error: "You are not connected to a room." });
      return;
    }

    const text = sanitizeInput(payload.text, 2000);
    let attachment = null;

    if (payload.attachment) {
      const result = validateAttachment(payload.attachment);
      if (!result.valid) {
        callback?.({ ok: false, error: result.error });
        return;
      }
      attachment = result.attachment;
    }

    if (!text && !attachment) {
      callback?.({ ok: false, error: "Message or attachment is required." });
      return;
    }

    io.to(sender.room).emit("message", {
      id: crypto.randomUUID(),
      type: "chat",
      senderId: socket.id,
      user: sender.name,
      text,
      attachment,
      timestamp: Date.now(),
    });

    socket.to(sender.room).emit("userTyping", {
      id: socket.id,
      user: sender.name,
      isTyping: false,
    });

    callback?.({ ok: true });
  });

  socket.on("typing", (payload = {}) => {
    const sender = users.get(socket.id);
    if (!sender) return;

    socket.to(sender.room).emit("userTyping", {
      id: socket.id,
      user: sender.name,
      isTyping: Boolean(payload.isTyping),
    });
  });

  socket.on("disconnect", () => {
    leaveCurrentRoom(socket);
  });
});

server.listen(port, () => {
  console.log(`temp-chat server listening on http://localhost:${port}`);
});
