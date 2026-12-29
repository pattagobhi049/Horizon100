'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = Number(process.env.PORT) || 3001;
const PUBLIC_DIR = path.join(__dirname, 'public');
const CARS_DIR = 'D:\\CAR_AG';
const MAP_GLB_PATH = 'C:\\Users\\user\\Downloads\\space_loop_city.glb';

const TOTAL_DISTANCE_KM = 100;
const TOTAL_DISTANCE_M = TOTAL_DISTANCE_KM * 1000; // 100,000 m
const MAX_PLAYERS = 8;

const CAR_TYPES = ['mustang67', 'bmw', 'eb110', 'bolide', 'gt3', 'porsche', 'gt', 'rally', 'suv', 'hyper'];
const PALETTE = [
  '#ff4d4d', // racing red
  '#00e5ff', // electric cyan
  '#ffd166', // sunburst gold
  '#52ff7d', // lime
  '#b388ff', // violet
  '#ff8c42', // sunset orange
  '#ff4d8d', // magenta
  '#f0f4ff', // pearl white
];

// ---------------------------------------------------------------------------
// Zero-Dependency RFC 6455 WebSocket Implementation
// ---------------------------------------------------------------------------
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

class WsClient {
  constructor(socket, id) {
    this.socket = socket;
    this.id = id;
    this.buffer = Buffer.alloc(0);
    this.closed = false;
    this.onMessage = null;
    this.onClose = null;

    socket.on('data', (chunk) => this._handleData(chunk));
    socket.on('close', () => this._emitClose());
    socket.on('error', () => this._emitClose());
  }

  sendJson(obj) {
    if (this.closed) return;
    const data = Buffer.from(JSON.stringify(obj), 'utf8');
    this._sendFrame(0x01, data);
  }

  close() {
    if (this.closed) return;
    try { this._sendFrame(0x08, Buffer.alloc(0)); } catch (_) {}
    this.closed = true;
    this.socket.destroy();
  }

  _sendFrame(opcode, payload) {
    if (this.closed || this.socket.destroyed) return;
    const len = payload.length;
    let header;
    if (len < 126) {
      header = Buffer.alloc(2);
      header[0] = 0x80 | opcode;
      header[1] = len;
    } else if (len < 65536) {
      header = Buffer.alloc(4);
      header[0] = 0x80 | opcode;
      header[1] = 126;
      header.writeUInt16BE(len, 2);
    } else {
      header = Buffer.alloc(10);
      header[0] = 0x80 | opcode;
      header[1] = 127;
      header.writeBigUInt64BE(BigInt(len), 2);
    }
    this.socket.write(Buffer.concat([header, payload]));
  }

  _handleData(chunk) {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    while (this.buffer.length >= 2) {
      const b0 = this.buffer[0];
      const b1 = this.buffer[1];
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let payloadLen = b1 & 0x7f;
      let offset = 2;

      if (payloadLen === 126) {
        if (this.buffer.length < 4) return;
        payloadLen = this.buffer.readUInt16BE(2);
        offset = 4;
      } else if (payloadLen === 127) {
        if (this.buffer.length < 10) return;
        payloadLen = Number(this.buffer.readBigUInt64BE(2));
        offset = 10;
      }

      if (payloadLen > 1024 * 64) {
        this.close();
        return;
      }

      const maskLen = masked ? 4 : 0;
      if (this.buffer.length < offset + maskLen + payloadLen) return;

      const mask = masked ? this.buffer.subarray(offset, offset + 4) : null;
      const payload = Buffer.from(
        this.buffer.subarray(offset + maskLen, offset + maskLen + payloadLen)
      );
      this.buffer = this.buffer.subarray(offset + maskLen + payloadLen);

      if (masked && mask) {
        for (let i = 0; i < payload.length; i++) {
          payload[i] ^= mask[i & 3];
        }
      }

      if (opcode === 0x08) {
        this._emitClose();
        this.socket.end();
        return;
      }
      if (opcode === 0x09) {
        this._sendFrame(0x0a, payload);
        continue;
      }
      if (opcode === 0x01 && this.onMessage) {
        try {
          this.onMessage(JSON.parse(payload.toString('utf8')));
        } catch (_) {}
      }
    }
  }

  _emitClose() {
    if (this.closed) return;
    this.closed = true;
    if (this.onClose) this.onClose();
  }
}

// ---------------------------------------------------------------------------
// Rooms & State
// ---------------------------------------------------------------------------
const rooms = new Map();
const clients = new Map();
let nextId = 1;

function genRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 4; i++) code += chars[Math.floor(Math.random() * chars.length)];
  return code;
}

function sanitizeName(raw) {
  return (
    String(raw || '')
      .replace(/[^a-zA-Z0-9_\- ]/g, '')
      .trim()
      .slice(0, 14) || 'DRIVER'
  );
}

function createRoom(hostId, targetKm = TOTAL_DISTANCE_KM) {
  let code = genRoomCode();
  while (rooms.has(code)) code = genRoomCode();
  const allowedKm = [10, 25, 50, 100];
  const km = allowedKm.includes(Number(targetKm)) ? Number(targetKm) : 100;
  const room = {
    code,
    hostId,
    seed: Math.floor(Math.random() * 999999),
    state: 'lobby', // lobby | countdown | racing | ended
    targetKm: km,
    countdown: 0,
    elapsed: 0,
    players: new Map(),
    finishOrder: [],
  };
  rooms.set(code, room);
  return room;
}

function makePlayer(id, name, carType, color) {
  return {
    id,
    name,
    carType: CAR_TYPES.includes(carType) ? carType : 'gt',
    color: PALETTE.includes(color) ? color : PALETTE[0],
    ready: false,
    dist: 0, // progress toward destination (meters)
    wx: 0,
    wy: 0,
    wz: 0,
    heading: 0,
    x: 0,
    speed: 0, // km/h
    steer: 0,
    boosting: false,
    braking: false,
    finished: false,
    finishTime: 0,
  };
}

function broadcastRoom(room, msg) {
  for (const p of room.players.values()) {
    const c = clients.get(p.id);
    if (c && c.ws) c.ws.sendJson(msg);
  }
}

function emitRoomUpdate(room) {
  const players = [];
  for (const p of room.players.values()) {
    players.push({
      id: p.id,
      name: p.name,
      carType: p.carType,
      color: p.color,
      ready: p.ready,
      dist: Math.round(p.dist),
      finished: p.finished,
      finishTime: p.finishTime,
    });
  }
  broadcastRoom(room, {
    type: 'room_update',
    room: {
      code: room.code,
      hostId: room.hostId,
      seed: room.seed,
      state: room.state,
      targetKm: room.targetKm,
      players,
      finishOrder: room.finishOrder,
    },
  });
}

function emitRoomsList(ws) {
  const list = [];
  for (const r of rooms.values()) {
    list.push({
      code: r.code,
      count: r.players.size,
      max: MAX_PLAYERS,
      state: r.state,
      targetKm: r.targetKm,
    });
  }
  ws.sendJson({ type: 'rooms_list', rooms: list });
}

function leaveRoom(clientId) {
  const c = clients.get(clientId);
  if (!c || !c.roomCode) return;
  const room = rooms.get(c.roomCode);
  c.roomCode = null;
  if (!room) return;
  room.players.delete(clientId);
  if (room.players.size === 0) {
    rooms.delete(room.code);
    return;
  }
  if (room.hostId === clientId) {
    room.hostId = Array.from(room.players.keys())[0];
  }
  emitRoomUpdate(room);
}

function startRace(room) {
  room.state = 'countdown';
  room.countdown = 3.2;
  room.elapsed = 0;
  room.finishOrder = [];
  const laneOffsets = [-0.55, 0.55, -0.2, 0.2, -0.75, 0.75, -0.4, 0.4];
  let idx = 0;
  for (const p of room.players.values()) {
    p.dist = 0;
    p.x = laneOffsets[idx % laneOffsets.length];
    p.wx = p.x * 7.5;
    p.wy = 0;
    p.wz = 0;
    p.heading = 0;
    p.speed = 0;
    p.steer = 0;
    p.boosting = false;
    p.braking = false;
    p.finished = false;
    p.finishTime = 0;
    idx++;
  }
  emitRoomUpdate(room);
  broadcastSnapshot(room);
}

function broadcastSnapshot(room) {
  const players = [];
  for (const p of room.players.values()) {
    players.push({
      id: p.id,
      name: p.name,
      carType: p.carType,
      color: p.color,
      dist: Math.round(p.dist * 10) / 10,
      wx: Math.round((p.wx || 0) * 100) / 100,
      wy: Math.round((p.wy || 0) * 100) / 100,
      wz: Math.round((p.wz || 0) * 100) / 100,
      heading: Math.round((p.heading || 0) * 1000) / 1000,
      x: Math.round(p.x * 1000) / 1000,
      speed: Math.round(p.speed),
      steer: Math.round(p.steer * 100) / 100,
      boosting: p.boosting,
      braking: p.braking,
      finished: p.finished,
      finishTime: p.finishTime,
    });
  }
  broadcastRoom(room, {
    type: 'snapshot',
    state: room.state,
    countdown: Math.ceil(room.countdown),
    elapsed: Math.round(room.elapsed * 10) / 10,
    targetKm: room.targetKm,
    players,
  });
}

function handleMessage(clientId, msg) {
  const c = clients.get(clientId);
  if (!c || !msg || typeof msg.type !== 'string') return;

  switch (msg.type) {
    case 'list_rooms':
      emitRoomsList(c.ws);
      break;

    case 'create_room': {
      leaveRoom(clientId);
      const room = createRoom(clientId, msg.targetKm || 100);
      const p = makePlayer(clientId, sanitizeName(msg.name), msg.carType, msg.color);
      room.players.set(clientId, p);
      c.roomCode = room.code;
      c.ws.sendJson({ type: 'joined_room', playerId: clientId, code: room.code, seed: room.seed });
      emitRoomUpdate(room);
      break;
    }

    case 'join_room': {
      const code = String(msg.code || '').toUpperCase().trim();
      const room = rooms.get(code);
      if (!room) {
        c.ws.sendJson({ type: 'error', message: `Room "${code}" not found.` });
        return;
      }
      if (room.players.size >= MAX_PLAYERS) {
        c.ws.sendJson({ type: 'error', message: 'Room is full (8/8).' });
        return;
      }
      leaveRoom(clientId);
      const p = makePlayer(clientId, sanitizeName(msg.name), msg.carType, msg.color);
      room.players.set(clientId, p);
      c.roomCode = room.code;
      c.ws.sendJson({ type: 'joined_room', playerId: clientId, code: room.code, seed: room.seed });
      emitRoomUpdate(room);
      break;
    }

    case 'quick_join': {
      let target = null;
      for (const r of rooms.values()) {
        if (r.players.size < MAX_PLAYERS) {
          target = r;
          break;
        }
      }
      if (target) {
        handleMessage(clientId, {
          type: 'join_room',
          code: target.code,
          name: msg.name,
          carType: msg.carType,
          color: msg.color,
        });
      } else {
        handleMessage(clientId, {
          type: 'create_room',
          name: msg.name,
          carType: msg.carType,
          color: msg.color,
          targetKm: 100,
        });
      }
      break;
    }

    case 'leave_room':
      leaveRoom(clientId);
      c.ws.sendJson({ type: 'left_room' });
      emitRoomsList(c.ws);
      break;

    case 'update_car': {
      const room = rooms.get(c.roomCode);
      if (!room) return;
      const p = room.players.get(clientId);
      if (!p) return;
      if (CAR_TYPES.includes(msg.carType)) p.carType = msg.carType;
      if (PALETTE.includes(msg.color)) p.color = msg.color;
      emitRoomUpdate(room);
      break;
    }

    case 'toggle_ready': {
      const room = rooms.get(c.roomCode);
      if (!room || room.state !== 'lobby') return;
      const p = room.players.get(clientId);
      if (p) {
        p.ready = !p.ready;
        emitRoomUpdate(room);
      }
      break;
    }

    case 'set_target_km': {
      const room = rooms.get(c.roomCode);
      if (!room || room.hostId !== clientId || room.state !== 'lobby') return;
      const allowedKm = [10, 25, 50, 100];
      const km = Number(msg.targetKm);
      if (allowedKm.includes(km)) {
        room.targetKm = km;
        emitRoomUpdate(room);
      }
      break;
    }

    case 'start_race': {
      const room = rooms.get(c.roomCode);
      if (!room || room.hostId !== clientId) return;
      startRace(room);
      break;
    }

    case 'return_lobby': {
      const room = rooms.get(c.roomCode);
      if (!room || room.hostId !== clientId) return;
      room.state = 'lobby';
      for (const p of room.players.values()) p.ready = false;
      emitRoomUpdate(room);
      break;
    }

    case 'telemetry': {
      const room = rooms.get(c.roomCode);
      if (!room || room.state !== 'racing') return;
      const p = room.players.get(clientId);
      if (!p || p.finished) return;

      const maxM = room.targetKm * 1000;
      const newDist = Math.max(0, Math.min(maxM, Number(msg.dist) || 0));
      p.dist = newDist;
      if (Number.isFinite(msg.wx)) p.wx = msg.wx;
      if (Number.isFinite(msg.wy)) p.wy = msg.wy;
      if (Number.isFinite(msg.wz)) p.wz = msg.wz;
      if (Number.isFinite(msg.heading)) p.heading = msg.heading;
      p.x = Math.max(-1.6, Math.min(1.6, Number(msg.x) || 0));
      p.speed = Math.max(0, Math.min(360, Number(msg.speed) || 0));
      p.steer = Math.max(-1, Math.min(1, Number(msg.steer) || 0));
      p.boosting = !!msg.boosting;
      p.braking = !!msg.braking;

      if (p.dist >= maxM && !p.finished) {
        p.finished = true;
        p.finishTime = Math.round(room.elapsed * 10) / 10;
        room.finishOrder.push({
          id: p.id,
          name: p.name,
          carType: p.carType,
          color: p.color,
          finishTime: p.finishTime,
        });
        emitRoomUpdate(room);

        // If all players finished, end race
        const allDone = Array.from(room.players.values()).every((pl) => pl.finished);
        if (allDone) {
          room.state = 'ended';
          emitRoomUpdate(room);
        }
      }
      break;
    }
  }
}

// ---------------------------------------------------------------------------
// 20 Hz Broadcast & Countdown Loop
// ---------------------------------------------------------------------------
setInterval(() => {
  const dt = 0.05;
  for (const room of rooms.values()) {
    if (room.state === 'countdown') {
      room.countdown -= dt;
      if (room.countdown <= 0) {
        room.countdown = 0;
        room.state = 'racing';
        emitRoomUpdate(room);
      }
      broadcastSnapshot(room);
    } else if (room.state === 'racing') {
      room.elapsed += dt;
      broadcastSnapshot(room);
    }
  }
}, 50);

// ---------------------------------------------------------------------------
// Static HTTP + WebSocket Upgrade Server
// ---------------------------------------------------------------------------
const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
};

const server = http.createServer((req, res) => {
  const reqPath = decodeURIComponent((req.url || '/').split('?')[0]);
  if (reqPath === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, rooms: rooms.size, clients: clients.size }));
    return;
  }

  let filePath;
  let baseDir = PUBLIC_DIR;
  if (reqPath === '/map.glb') {
    filePath = MAP_GLB_PATH;
    baseDir = path.dirname(MAP_GLB_PATH);
  } else if (reqPath.startsWith('/cars/')) {
    baseDir = path.resolve(CARS_DIR);
    filePath = path.resolve(baseDir, reqPath.slice('/cars/'.length));
  } else {
    filePath = path.resolve(PUBLIC_DIR, reqPath === '/' ? 'index.html' : reqPath.slice(1));
  }

  if (!filePath.startsWith(baseDir)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) {
      res.writeHead(404);
      res.end('Not Found');
      return;
    }
    const ext = path.extname(filePath);
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Content-Length': stat.size,
    });
    fs.createReadStream(filePath).pipe(res);
  });
});

server.on('upgrade', (req, socket) => {
  if ((req.headers.upgrade || '').toLowerCase() !== 'websocket') {
    socket.destroy();
    return;
  }
  const key = req.headers['sec-websocket-key'];
  if (!key) {
    socket.destroy();
    return;
  }
  const accept = crypto.createHash('sha1').update(key + WS_GUID).digest('base64');
  socket.write(
    [
      'HTTP/1.1 101 Switching Protocols',
      'Upgrade: websocket',
      'Connection: Upgrade',
      `Sec-WebSocket-Accept: ${accept}`,
      '\r\n',
    ].join('\r\n')
  );

  const clientId = `d_${nextId++}`;
  const ws = new WsClient(socket, clientId);
  clients.set(clientId, { ws, roomCode: null });

  ws.sendJson({ type: 'welcome', playerId: clientId });
  emitRoomsList(ws);

  ws.onMessage = (msg) => handleMessage(clientId, msg);
  ws.onClose = () => {
    leaveRoom(clientId);
    clients.delete(clientId);
  };
});

server.listen(PORT, () => {
  console.log(`HORIZON 100 multiplayer driving server running at http://localhost:${PORT}`);
});
