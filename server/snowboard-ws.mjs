#!/usr/bin/env node
// Lightweight, zero-dependency RFC 6455 WebSocket room relay for Snowboard Pose multiplayer.
// Runs on PORT (default 3002), intended to sit behind nginx TLS proxy at /snowboard/ws.

import http from "node:http";
import crypto from "node:crypto";

const PORT = Number(process.env.PORT || 3002);
const HOST = process.env.HOST || "127.0.0.1";
const WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
const MAX_PAYLOAD_BYTES = 16 * 1024;

// Map<roomCode, Set<Client>>
const rooms = new Map();

function encodeWsFrame(opcode, payloadBuf) {
  const len = payloadBuf.length;
  let header;
  if (len < 126) {
    header = Buffer.allocUnsafe(2);
    header[0] = 0x80 | opcode;
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.allocUnsafe(4);
    header[0] = 0x80 | opcode;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.allocUnsafe(10);
    header[0] = 0x80 | opcode;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payloadBuf]);
}

function sendText(socket, text) {
  if (socket.destroyed || !socket.writable) return;
  try {
    socket.write(encodeWsFrame(0x1, Buffer.from(text, "utf8")));
  } catch {
    // Ignore broken pipe
  }
}

function sendPong(socket, payload) {
  if (socket.destroyed || !socket.writable) return;
  try {
    socket.write(encodeWsFrame(0xa, payload));
  } catch {
    // Ignore
  }
}

function sendPing(socket) {
  if (socket.destroyed || !socket.writable) return;
  try {
    socket.write(encodeWsFrame(0x9, Buffer.alloc(0)));
  } catch {
    // Ignore
  }
}

function broadcastToRoom(roomCode, senderClient, text) {
  const members = rooms.get(roomCode);
  if (!members) return;
  const frame = encodeWsFrame(0x1, Buffer.from(text, "utf8"));
  for (const member of members) {
    if (member === senderClient || member.socket.destroyed || !member.socket.writable) continue;
    try {
      member.socket.write(frame);
    } catch {
      // Ignore broken socket
    }
  }
}

function removeClient(client) {
  const members = rooms.get(client.roomCode);
  if (!members) return;
  members.delete(client);
  if (members.size === 0) {
    rooms.delete(client.roomCode);
  }
}

const server = http.createServer((req, res) => {
  if (req.url === "/health") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: true, rooms: rooms.size }));
    return;
  }
  res.writeHead(426, { "Content-Type": "text/plain" });
  res.end("WebSocket upgrade required");
});

server.on("upgrade", (req, socket, head) => {
  try {
    const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
    const rawRoom = (url.searchParams.get("room") || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    const roomCode = rawRoom.slice(0, 8);
    const key = req.headers["sec-websocket-key"];

    if (!key || roomCode.length < 4) {
      socket.write("HTTP/1.1 400 Bad Request\r\n\r\n");
      socket.destroy();
      return;
    }

    const acceptKey = crypto
      .createHash("sha1")
      .update(key + WS_GUID)
      .digest("base64");

    socket.write(
      [
        "HTTP/1.1 101 Switching Protocols",
        "Upgrade: websocket",
        "Connection: Upgrade",
        `Sec-WebSocket-Accept: ${acceptKey}`,
        "\r\n",
      ].join("\r\n")
    );
    socket.setNoDelay(true);

    const client = {
      socket,
      roomCode,
      alive: true,
      buffer: head && head.length ? Buffer.from(head) : Buffer.alloc(0),
      fragments: [],
    };

    if (!rooms.has(roomCode)) {
      rooms.set(roomCode, new Set());
    }
    rooms.get(roomCode).add(client);

    const processBuffer = () => {
      while (client.buffer.length >= 2) {
        const b0 = client.buffer[0];
        const b1 = client.buffer[1];
        const fin = (b0 & 0x80) !== 0;
        const opcode = b0 & 0x0f;
        const masked = (b1 & 0x80) !== 0;
        let payloadLen = b1 & 0x7f;
        let offset = 2;

        if (payloadLen === 126) {
          if (client.buffer.length < offset + 2) return;
          payloadLen = client.buffer.readUInt16BE(offset);
          offset += 2;
        } else if (payloadLen === 127) {
          if (client.buffer.length < offset + 8) return;
          const bigLen = client.buffer.readBigUInt64BE(offset);
          if (bigLen > BigInt(MAX_PAYLOAD_BYTES)) {
            socket.destroy();
            return;
          }
          payloadLen = Number(bigLen);
          offset += 8;
        }

        if (payloadLen > MAX_PAYLOAD_BYTES) {
          socket.destroy();
          return;
        }

        const maskLen = masked ? 4 : 0;
        if (client.buffer.length < offset + maskLen + payloadLen) return;

        let maskKey = null;
        if (masked) {
          maskKey = client.buffer.subarray(offset, offset + 4);
          offset += 4;
        }

        const payload = Buffer.from(client.buffer.subarray(offset, offset + payloadLen));
        client.buffer = client.buffer.subarray(offset + payloadLen);

        if (masked && maskKey) {
          for (let i = 0; i < payload.length; i++) {
            payload[i] ^= maskKey[i & 3];
          }
        }

        client.alive = true;

        if (opcode === 0x8) {
          // Close
          try {
            socket.write(encodeWsFrame(0x8, Buffer.alloc(0)));
          } catch {
            // Ignore
          }
          socket.end();
          return;
        } else if (opcode === 0x9) {
          // Ping -> Pong
          sendPong(socket, payload);
        } else if (opcode === 0xa) {
          // Pong
          client.alive = true;
        } else if (opcode === 0x1 || opcode === 0x0) {
          client.fragments.push(payload);
          if (fin) {
            const full = Buffer.concat(client.fragments);
            client.fragments = [];
            if (full.length <= MAX_PAYLOAD_BYTES) {
              const text = full.toString("utf8");
              broadcastToRoom(roomCode, client, text);
            }
          }
        }
      }
    };

    if (client.buffer.length > 0) {
      processBuffer();
    }

    socket.on("data", (chunk) => {
      client.buffer = Buffer.concat([client.buffer, chunk]);
      processBuffer();
    });

    const cleanup = () => {
      removeClient(client);
    };

    socket.on("close", cleanup);
    socket.on("error", () => {
      cleanup();
      socket.destroy();
    });
  } catch {
    socket.destroy();
  }
});

// Keepalive ping every 25s to clear dead mobile sockets cleanly
const pingInterval = setInterval(() => {
  for (const members of rooms.values()) {
    for (const client of members) {
      if (!client.alive) {
        removeClient(client);
        client.socket.destroy();
        continue;
      }
      client.alive = false;
      sendPing(client.socket);
    }
  }
}, 25000);

server.on("close", () => clearInterval(pingInterval));

server.listen(PORT, HOST, () => {
  console.log(`snowboard-ws relay listening on ws://${HOST}:${PORT}`);
});
