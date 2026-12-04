# temp-chat — Ephemeral Real-Time Chat App

A full-stack temporary, zero-history real-time chat application built with **React**, **Vite**, **Express**, and **Socket.IO**. Users can pick a display name, join or create ephemeral chat rooms, see who is currently online, view live typing indicators, and exchange messages in real time—with zero database persistence.

## Features

- **Ephemeral room-based messaging** via Socket.IO WebSockets (no database, auto-clears when users leave)
- **Optional room passcodes** (salted `scrypt` hash in memory) to lock private rooms against unauthorized joins
- **File & image sharing (up to 5 MB)** via file picker, drag-and-drop, or clipboard paste with borderless image rendering and lightbox preview
- **Voice messages (audio notes)** recorded directly in the browser with inline audio playback
- **Quick room presets** (`#General`, `#Tech`, `#Design`, `#Random`) or any custom room name
- **Live online users list** per room (with mobile slide-out drawer)
- **Real-time typing indicator** and **localized message timestamps**
- **System join/leave notifications** and automatic reconnection status banner
- **Full-bleed light workspace UI** built with clean CSS custom properties

## Tech Stack

- **Frontend:** React 18, React Router v7, Socket.IO Client, Vite
- **Backend:** Node.js, Express, Socket.IO, CORS

## Project Structure

```text
React-Chat-App/
├── Chat-App/               # React + Vite frontend
│   ├── src/
│   │   ├── components/
│   │   │   ├── join/       # Join room screen
│   │   │   ├── chat/       # Chat shell, user list, typing bar, input
│   │   │   └── message/    # Chat & system message bubbles
│   │   ├── App.jsx
│   │   └── index.css
│   └── .env.example
└── server/                 # Express + Socket.IO backend
    ├── index.js
    └── .env.example
```

## Getting Started

### Prerequisites

- Node.js `>= 18` (tested on Node `20.x`)
- npm

### 1. Start the Backend Server

```bash
cd server
npm install
npm run dev
```

The server runs on `http://localhost:4500` by default (configurable via `PORT` and `CLIENT_ORIGIN`).

### 2. Start the Frontend Client

Open a second terminal:

```bash
cd Chat-App
npm install
npm run dev
```

Open the local Vite URL (typically `http://localhost:5173`) in two browser tabs to test real-time messaging across users and rooms.

## Environment Variables

- **Frontend (`Chat-App/.env`):**
  - `VITE_SOCKET_URL` — Backend server URL (defaults to `http://localhost:4500`)
- **Backend (`server/.env`):**
  - `PORT` — HTTP/Socket.IO server port (defaults to `4500`)
  - `CLIENT_ORIGIN` — Allowed CORS origin (defaults to `*`)

## Scripts

- `server`: `npm start` (run server) | `npm run dev` (run with `node --watch`)
- `Chat-App`: `npm run dev` | `npm run build` | `npm run lint` | `npm run preview`

## Deploying on Render

This repository includes a [`render.yaml`](./render.yaml) Blueprint for deploying both the Node.js Socket.IO backend and the React static frontend on Render:

1. Push this repository to GitHub.
2. Deploy the **Backend (`server/`)** as a **Web Service** on Render (`Build: npm install`, `Start: npm start`), and copy its `https://...onrender.com` URL.
3. Deploy the **Frontend (`Chat-App/`)** as a **Static Site** on Render (`Build: npm install && npm run build`, `Publish Directory: dist`) with a rewrite rule `/* -> /index.html` and environment variable:
   - `VITE_SOCKET_URL=https://your-backend-service.onrender.com`
4. *(Recommended)* In the Backend service environment variables, set `CLIENT_ORIGIN=https://your-frontend-site.onrender.com` to restrict CORS to your deployed frontend.
