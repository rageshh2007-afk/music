const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const crypto = require("crypto");

const app = express();
const server = http.createServer(app);
const io = new Server(server);
const PORT = process.env.PORT || 3000;
app.use(express.static("public"));

const rooms = new Map();
const code = () => Math.random().toString(36).slice(2, 8).toUpperCase();
const token = () => crypto.randomBytes(24).toString("hex");
const clean = (s, max = 180) => String(s || "").trim().slice(0, max);
const roomOf = socket => socket.data.room && rooms.get(socket.data.room);
const isOriginalHost = (socket, room) => !!room && socket.data.hostToken === room.hostToken;

function snapshot(room) {
  return {
    roomCode: room.code, hostName: room.hostName, hostOnline: !!room.hostSocketId,
    users: [...room.users.values()].map(u => ({ id: u.id, name: u.name, role: u.role, online: u.online })),
    track: room.track, playing: room.playing, position: room.position,
    updatedAt: room.updatedAt, requests: room.requests
  };
}
function emitState(room) { io.to(room.code).emit("room-state", snapshot(room)); }
function setMaster(room, patch) {
  Object.assign(room, patch, { updatedAt: Date.now() });
  emitState(room);
}
function addMessage(room, message) {
  room.messages.push(message);
  if (room.messages.length > 100) room.messages.shift();
  io.to(room.code).emit("chat-message", message);
}

io.on("connection", socket => {
  socket.on("create-room", ({ name }) => {
    const roomCode = code(), hostToken = token(), userName = clean(name, 24) || "Host";
    const room = {
      code: roomCode, hostToken, hostName: userName, hostSocketId: socket.id,
      users: new Map(), track: null, playing: false, position: 0, updatedAt: Date.now(),
      requests: [], messages: []
    };
    room.users.set(socket.id, { id: socket.id, name: userName, role: "host", online: true });
    rooms.set(roomCode, room);
    socket.join(roomCode);
    socket.data.room = roomCode; socket.data.hostToken = hostToken;
    socket.emit("room-created", { roomCode, hostToken, state: snapshot(room), messages: room.messages });
    emitState(room);
  });

  socket.on("join-room", ({ roomCode, name, hostToken }) => {
    const key = clean(roomCode, 8).toUpperCase(), room = rooms.get(key);
    if (!room) return socket.emit("error-message", "Room not found. Check the room code.");
    const userName = clean(name, 24) || "Guest";
    const owner = hostToken && hostToken === room.hostToken;
    const role = owner ? "host" : "receiver";
    if (owner && room.hostSocketId && room.hostSocketId !== socket.id) {
      const old = io.sockets.sockets.get(room.hostSocketId);
      if (old && old.connected) return socket.emit("error-message", "The original host is already connected.");
    }
    socket.join(key); socket.data.room = key;
    if (owner) {
      socket.data.hostToken = hostToken; room.hostSocketId = socket.id;
      room.hostName = userName || room.hostName;
      room.users.set(socket.id, { id: socket.id, name: room.hostName, role: "host", online: true });
      room.playing = false; room.updatedAt = Date.now();
    } else {
      room.users.set(socket.id, { id: socket.id, name: userName, role, online: true });
    }
    socket.emit("room-joined", { state: snapshot(room), messages: room.messages, role });
    emitState(room);
  });

  socket.on("set-playback", ({ action, position }) => {
    const room = roomOf(socket);
    if (!isOriginalHost(socket, room)) return socket.emit("error-message", "Only the original host can control room playback.");
    if (action === "play") setMaster(room, { playing: true, position: Math.max(0, Number(position) || room.position) });
    else if (action === "pause") setMaster(room, { playing: false, position: Math.max(0, Number(position) || room.position) });
    else if (action === "stop") setMaster(room, { playing: false, position: 0 });
    io.to(room.code).emit("master-transport", { action, position: room.position });
  });

  socket.on("host-seek", ({ position }) => {
    const room = roomOf(socket);
    if (!isOriginalHost(socket, room)) return;
    setMaster(room, { position: Math.max(0, Number(position) || 0) });
    io.to(room.code).emit("host-seeked", { position: room.position });
  });

  socket.on("change-track", track => {
    const room = roomOf(socket);
    if (!isOriginalHost(socket, room)) return socket.emit("error-message", "Only the original host can change the song.");
    const title = clean(track && track.title, 100), url = clean(track && track.url, 500);
    const type = track && track.type === "youtube" ? "youtube" : "audio";
    if (!title || !url) return socket.emit("error-message", "Enter a song title and a valid URL.");
    if (type === "youtube" && !/(youtube\.com|youtu\.be)/i.test(url)) return socket.emit("error-message", "Enter a valid YouTube URL.");
    if (type === "audio" && !/^https?:\/\//i.test(url)) return socket.emit("error-message", "Audio URL must start with http:// or https://.");
    room.track = { title, url, type };
    setMaster(room, { track: room.track, playing: false, position: 0 });
    io.to(room.code).emit("track-changed", { track: room.track, playing: false, position: 0 });
  });

  socket.on("request-song", ({ title, url }) => {
    const room = roomOf(socket);
    if (!room) return;
    const request = { id: token().slice(0, 12), from: room.users.get(socket.id)?.name || "Guest",
      title: clean(title, 100), url: clean(url, 500), createdAt: Date.now() };
    if (!request.title || !request.url) return socket.emit("error-message", "Enter a song name and link.");
    room.requests.push(request); io.to(room.code).emit("requests-updated", room.requests);
  });

  socket.on("decide-request", ({ id, accept }) => {
    const room = roomOf(socket);
    if (!isOriginalHost(socket, room)) return socket.emit("error-message", "Only the original host can approve song requests.");
    const request = room.requests.find(r => r.id === id);
    if (!request) return;
    room.requests = room.requests.filter(r => r.id !== id);
    io.to(room.code).emit("requests-updated", room.requests);
    if (accept) socket.emit("approved-request", request);
  });

  socket.on("chat-message", text => {
    const room = roomOf(socket);
    if (!room) return;
    const message = { from: room.users.get(socket.id)?.name || "Guest", text: clean(text, 500), time: Date.now() };
    if (!message.text) return;
    addMessage(room, message);
  });

  socket.on("disconnect", () => {
    const room = roomOf(socket);
    if (!room) return;
    const user = room.users.get(socket.id);
    if (user) user.online = false;
    if (isOriginalHost(socket, room)) {
      room.hostSocketId = null; room.playing = false; room.updatedAt = Date.now();
      io.to(room.code).emit("host-offline");
    }
    emitState(room);
  });
});
server.listen(PORT, () => console.log(`Sync Music Room running at http://localhost:${PORT}`));
