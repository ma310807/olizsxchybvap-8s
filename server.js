const express = require('express');
const http = require('http');
const path = require('path');
const { WebSocketServer, WebSocket } = require('ws');

const app = express();
const server = http.createServer(app);
const wss = new WebSocketServer({ server });
const rooms = new Map();

app.use(express.static(__dirname));
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

function safeSend(ws, payload) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function broadcastToRoom(roomCode, sender, payload) {
  const room = rooms.get(roomCode);
  if (!room) return;

  for (const client of room) {
    if (client !== sender) safeSend(client, payload);
  }
}

function leaveCurrentRoom(ws) {
  const code = ws.roomCode;
  if (!code) return;

  const room = rooms.get(code);
  if (!room) {
    ws.roomCode = null;
    return;
  }

  room.delete(ws);
  broadcastToRoom(code, ws, { type: 'peer-left' });

  if (room.size === 0) rooms.delete(code);
  ws.roomCode = null;
}

wss.on('connection', (ws) => {
  ws.roomCode = null;

  ws.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      safeSend(ws, { type: 'error', message: 'Mensagem inválida.' });
      return;
    }

    if (msg.type === 'join') {
      const code = String(msg.room || '').trim().toUpperCase();
      if (!/^[A-Z0-9]{4,8}$/.test(code)) {
        safeSend(ws, { type: 'error', message: 'Código de sala inválido.' });
        return;
      }

      leaveCurrentRoom(ws);

      let room = rooms.get(code);
      if (!room) {
        room = new Set();
        rooms.set(code, room);
      }

      if (room.size >= 2) {
        safeSend(ws, { type: 'error', message: 'Essa sala já está cheia.' });
        return;
      }

      const peersBeforeJoin = room.size;
      room.add(ws);
      ws.roomCode = code;

      safeSend(ws, { type: 'joined', room: code, peers: peersBeforeJoin });
      broadcastToRoom(code, ws, { type: 'peer-joined' });
      return;
    }

    if (!ws.roomCode || msg.room !== ws.roomCode) {
      safeSend(ws, { type: 'error', message: 'Entre em uma sala primeiro.' });
      return;
    }

    if (['offer', 'answer', 'ice'].includes(msg.type)) {
      broadcastToRoom(ws.roomCode, ws, {
        type: msg.type,
        data: msg.data
      });
    }
  });

  ws.on('close', () => leaveCurrentRoom(ws));
  ws.on('error', () => leaveCurrentRoom(ws));
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, '0.0.0.0', () => {
  console.log(`ShareUp rodando em http://localhost:${PORT}`);
});
