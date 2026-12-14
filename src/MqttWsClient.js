// Minimal, zero-dependency MQTT 3.1.1 (QoS 0) client over browser WebSocket.
// Works reliably across mobile 5G/LTE CGNAT, strict Wi-Fi, and Safari/Chrome without WebRTC NAT issues.

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function encodeVarInt(value) {
  const bytes = [];
  let x = value;
  do {
    let digit = x % 128;
    x = Math.floor(x / 128);
    if (x > 0) digit |= 0x80;
    bytes.push(digit);
  } while (x > 0);
  return bytes;
}

function encodeMqttString(str) {
  const utf8 = encoder.encode(str);
  const out = new Uint8Array(2 + utf8.length);
  out[0] = (utf8.length >> 8) & 0xff;
  out[1] = utf8.length & 0xff;
  out.set(utf8, 2);
  return out;
}

function buildPacket(headerByte, bodyChunks) {
  let bodyLen = 0;
  for (const chunk of bodyChunks) bodyLen += chunk.length;
  const remLen = encodeVarInt(bodyLen);
  const packet = new Uint8Array(1 + remLen.length + bodyLen);
  packet[0] = headerByte;
  for (let i = 0; i < remLen.length; i++) {
    packet[1 + i] = remLen[i];
  }
  let offset = 1 + remLen.length;
  for (const chunk of bodyChunks) {
    packet.set(chunk, offset);
    offset += chunk.length;
  }
  return packet;
}

function buildConnectPacket(clientId, keepAliveSec = 25) {
  const protocolName = encodeMqttString("MQTT");
  const protocolLevel = new Uint8Array([4]); // MQTT 3.1.1
  const connectFlags = new Uint8Array([0x02]); // Clean Session
  const keepAlive = new Uint8Array([(keepAliveSec >> 8) & 0xff, keepAliveSec & 0xff]);
  const clientIdBytes = encodeMqttString(clientId);
  return buildPacket(0x10, [protocolName, protocolLevel, connectFlags, keepAlive, clientIdBytes]);
}

function buildSubscribePacket(packetId, topic) {
  const idBytes = new Uint8Array([(packetId >> 8) & 0xff, packetId & 0xff]);
  const topicBytes = encodeMqttString(topic);
  const qosByte = new Uint8Array([0x00]); // QoS 0
  return buildPacket(0x82, [idBytes, topicBytes, qosByte]);
}

function buildPublishPacket(topic, payloadText) {
  const topicBytes = encodeMqttString(topic);
  const payloadBytes = encoder.encode(payloadText);
  return buildPacket(0x30, [topicBytes, payloadBytes]);
}

const PINGREQ_PACKET = new Uint8Array([0xc0, 0x00]);
const DISCONNECT_PACKET = new Uint8Array([0xe0, 0x00]);

export class MqttWsClient {
  constructor({ urls, topic, clientId, onOpen, onClose, onMessage }) {
    this.urls = urls;
    this.urlIndex = 0;
    this.topic = topic;
    this.clientId = clientId;
    this.onOpen = onOpen;
    this.onClose = onClose;
    this.onMessage = onMessage;

    this.ws = null;
    this.connected = false;
    this.closedByUser = false;
    this.packetId = 1;
    this.pingTimer = null;
    this.reconnectTimer = null;
    this.connectTimeoutTimer = null;
    this.reconnectDelayMs = 600;
    this.rxBuffer = new Uint8Array(0);
  }

  connect() {
    if (this.closedByUser) return;
    this.cleanupSocket();

    const url = this.urls[this.urlIndex % this.urls.length];
    try {
      const ws = new WebSocket(url, ["mqtt"]);
      ws.binaryType = "arraybuffer";
      this.ws = ws;

      // Guard against hung half-open connections on mobile networks
      this.connectTimeoutTimer = setTimeout(() => {
        if (!this.connected && this.ws === ws) {
          try {
            ws.close();
          } catch {
            // Ignore
          }
        }
      }, 4500);

      ws.onopen = () => {
        if (this.ws !== ws || this.closedByUser) return;
        this.rxBuffer = new Uint8Array(0);
        ws.send(buildConnectPacket(this.clientId, 25));
      };

      ws.onmessage = (event) => {
        if (this.ws !== ws || this.closedByUser) return;
        if (event.data instanceof ArrayBuffer) {
          this.appendAndParse(new Uint8Array(event.data));
        }
      };

      ws.onerror = () => {
        // onclose will handle failover & reconnect
      };

      ws.onclose = () => {
        if (this.ws !== ws) return;
        const wasConnected = this.connected;
        this.cleanupSocket();
        if (wasConnected) {
          this.onClose?.();
        }
        if (!this.closedByUser) {
          this.urlIndex = (this.urlIndex + 1) % this.urls.length;
          this.scheduleReconnect();
        }
      };
    } catch {
      this.urlIndex = (this.urlIndex + 1) % this.urls.length;
      this.scheduleReconnect();
    }
  }

  appendAndParse(chunk) {
    const merged = new Uint8Array(this.rxBuffer.length + chunk.length);
    merged.set(this.rxBuffer, 0);
    merged.set(chunk, this.rxBuffer.length);
    this.rxBuffer = merged;

    while (this.rxBuffer.length >= 2) {
      const packetType = this.rxBuffer[0] >> 4;
      const flags = this.rxBuffer[0] & 0x0f;

      // Decode MQTT variable-length remaining length
      let multiplier = 1;
      let remLen = 0;
      let offset = 1;
      let complete = false;
      while (offset < this.rxBuffer.length && offset <= 4) {
        const byte = this.rxBuffer[offset++];
        remLen += (byte & 0x7f) * multiplier;
        if ((byte & 0x80) === 0) {
          complete = true;
          break;
        }
        multiplier *= 128;
      }

      if (!complete || this.rxBuffer.length < offset + remLen) {
        break;
      }

      const body = this.rxBuffer.subarray(offset, offset + remLen);
      this.rxBuffer = this.rxBuffer.subarray(offset + remLen);

      this.handlePacket(packetType, flags, body);
    }
  }

  handlePacket(type, flags, body) {
    // CONNACK (2)
    if (type === 2) {
      if (body.length >= 2 && body[1] === 0) {
        if (this.connectTimeoutTimer) {
          clearTimeout(this.connectTimeoutTimer);
          this.connectTimeoutTimer = null;
        }
        this.connected = true;
        this.reconnectDelayMs = 600;

        // Subscribe to room topic immediately
        this.packetId = (this.packetId % 65535) + 1;
        this.ws?.send(buildSubscribePacket(this.packetId, this.topic));

        // Keepalive ping every 18s (below 25s broker timeout)
        this.pingTimer = setInterval(() => {
          if (this.ws && this.ws.readyState === WebSocket.OPEN) {
            try {
              this.ws.send(PINGREQ_PACKET);
            } catch {
              // Ignore
            }
          }
        }, 18000);

        this.onOpen?.();
      } else {
        this.ws?.close();
      }
      return;
    }

    // PUBLISH (3)
    if (type === 3) {
      if (body.length < 2) return;
      const topicLen = (body[0] << 8) | body[1];
      let payloadStart = 2 + topicLen;
      const qos = (flags >> 1) & 0x03;
      if (qos > 0) payloadStart += 2; // Skip Packet Identifier if broker sent QoS 1/2
      if (payloadStart > body.length) return;

      const payloadBytes = body.subarray(payloadStart);
      const text = decoder.decode(payloadBytes);
      try {
        const parsed = JSON.parse(text);
        this.onMessage?.(parsed);
      } catch {
        // Ignore malformed payloads
      }
    }
  }

  publish(obj) {
    if (!this.connected || !this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return false;
    }
    try {
      this.ws.send(buildPublishPacket(this.topic, JSON.stringify(obj)));
      return true;
    } catch {
      return false;
    }
  }

  ensureConnected() {
    if (this.closedByUser) return;
    if (!this.ws || this.ws.readyState === WebSocket.CLOSED || this.ws.readyState === WebSocket.CLOSING) {
      this.reconnectDelayMs = 600;
      this.connect();
    } else if (this.connected && this.ws.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(PINGREQ_PACKET);
      } catch {
        this.connect();
      }
    }
  }

  scheduleReconnect() {
    if (this.closedByUser || this.reconnectTimer) return;
    const delay = this.reconnectDelayMs;
    this.reconnectDelayMs = Math.min(5000, Math.round(this.reconnectDelayMs * 1.6));
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delay);
  }

  cleanupSocket() {
    this.connected = false;
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    if (this.connectTimeoutTimer) {
      clearTimeout(this.connectTimeoutTimer);
      this.connectTimeoutTimer = null;
    }
    if (this.ws) {
      const ws = this.ws;
      this.ws = null;
      try {
        ws.onopen = null;
        ws.onmessage = null;
        ws.onerror = null;
        ws.onclose = null;
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(DISCONNECT_PACKET);
        }
        ws.close();
      } catch {
        // Ignore
      }
    }
  }

  close() {
    this.closedByUser = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.cleanupSocket();
  }
}
