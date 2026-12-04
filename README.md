# temp-chat

## Overview

**temp-chat** is an ephemeral, zero-history real-time chat application. Users can enter a display name, join or create temporary chat rooms (with an optional passcode), share messages, images, files, and voice notes live—with no database persistence. Once everyone leaves a room, all room data clears automatically.

## Features

- Real-time, room-based messaging powered by Socket.IO
- Optional room passcodes (salted `scrypt` hash in memory) to lock private rooms
- File and image sharing up to 5 MB (file picker, drag-and-drop, and clipboard paste)
- Borderless image messages with full-screen lightbox preview and download
- In-browser voice message recording and inline audio playback
- Live online users list, typing indicators, and message timestamps
- Browser reload/tab-close warning so chats aren't lost accidentally
- Responsive light workspace UI for desktop and mobile

## Tech Stack

- **Frontend:** React 18, React Router, Socket.IO Client, Vite, CSS
- **Backend:** Node.js, Express, Socket.IO, CORS

## Project Structure

```text
React-Chat-App/
├── Chat-App/                     # React + Vite frontend
│   └── src/
│       ├── components/
│       │   ├── join/             # Join & room passcode form
│       │   ├── chat/             # Chat workspace, sidebar, recorder, lightbox
│       │   └── message/          # Text, image, audio, and file bubbles
│       ├── utils/                # Formatting helpers
│       ├── App.jsx
│       └── index.css
├── server/                       # Express + Socket.IO backend
│   ├── index.js
│   └── package.json
└── render.yaml                   # Render deployment blueprint
```
