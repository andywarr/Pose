import { MqttWsClient } from "./MqttWsClient.js";
import { PLAYER_PALETTES } from "./PlayerStyles.js";

const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const CODE_LENGTH = 5;
const NAME_STORAGE_KEY = "snowboard_pose_rider_name_v1";
const PEER_TIMEOUT_MS = 12000;
const HEARTBEAT_INTERVAL_MS = 1500;
const MQTT_BROKER_URLS = [
  "wss://broker.emqx.io:8084/mqtt",
  "wss://broker.hivemq.com:8884/mqtt",
];

export function generateJoinCode() {
  const bytes = new Uint8Array(CODE_LENGTH);
  if (typeof crypto !== "undefined" && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < CODE_LENGTH; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let code = "";
  for (let i = 0; i < CODE_LENGTH; i++) {
    code += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return code;
}

export function normalizeJoinCode(raw) {
  if (!raw || typeof raw !== "string") return "";
  const cleaned = raw.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return cleaned.slice(0, 8);
}

export function readJoinCodeFromURL() {
  try {
    const url = new URL(window.location.href);
    const paramCode = url.searchParams.get("join") || url.searchParams.get("room");
    if (paramCode) return normalizeJoinCode(paramCode);

    if (url.hash && url.hash.includes("join=")) {
      const hashParams = new URLSearchParams(url.hash.replace(/^#/, ""));
      const hashCode = hashParams.get("join");
      if (hashCode) return normalizeJoinCode(hashCode);
    }
  } catch {
    // Ignore malformed URLs
  }
  return "";
}

export function buildJoinLink(roomCode) {
  const url = new URL(window.location.href);
  if (!url.pathname.endsWith("/") && !url.pathname.endsWith(".html")) {
    url.pathname += "/";
  }
  url.searchParams.set("join", roomCode);
  url.hash = "";
  return url.toString();
}

export function hashStringToSeed(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) || 1337;
}

function createSessionPlayerId() {
  if (typeof crypto !== "undefined" && crypto.randomUUID) {
    return crypto.randomUUID().slice(0, 10);
  }
  return `p${Math.random().toString(36).slice(2, 10)}`;
}

function loadDefaultName() {
  try {
    const saved = localStorage.getItem(NAME_STORAGE_KEY);
    if (saved && saved.trim()) {
      return saved.trim().slice(0, 14);
    }
  } catch {
    // Ignore storage errors
  }
  return "";
}

function getOwnRelayUrl(roomCode) {
  try {
    const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
    const host = window.location.host;
    // Only probe same-origin /snowboard/ws when deployed on a real host (skip Vite localhost)
    if (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1") {
      return null;
    }
    const basePath = window.location.pathname.startsWith("/snowboard")
      ? "/snowboard/ws"
      : "/ws";
    return `${proto}//${host}${basePath}?room=${encodeURIComponent(roomCode)}`;
  } catch {
    return null;
  }
}

export class MultiplayerManager {
  constructor(callbacks = {}) {
    this.callbacks = callbacks;

    this.localId = createSessionPlayerId();
    this.localJoinedAt = Date.now();
    this.localName = loadDefaultName();
    this.localStatus = "lobby"; // "lobby" | "countdown" | "riding" | "crashed"
    this.localScore = 0;
    this.localDistanceMeters = 0;

    this.roomCode = null;
    this.isHost = false;
    this.round = 1;
    this.roomSeed = hashStringToSeed(`solo-${Date.now()}`);
    this.active = false;
    this.connectionState = "idle"; // "idle" | "connecting" | "connected" | "reconnecting"

    // Network transports
    this.channel = null; // Same-browser BroadcastChannel
    this.directWs = null; // Same-origin server WebSocket relay (preferred when nginx proxied)
    this.directWsConnected = false;
    this.directWsReconnectTimer = null;
    this.mqttClient = null; // Mobile-safe WSS MQTT fallback (works across 5G CGNAT/Wi-Fi immediately)
    this.mqttConnected = false;

    // Remote peers keyed by playerId
    this.peers = new Map();
    this.localColorIndex = 0;
    this.localSlotIndex = 0;

    this.sendSeq = 0;
    this.heartbeatInterval = null;
    this.cleanupInterval = null;
    this.lastStateBroadcastAt = 0;

    this.handleBeforeUnload = this.handleBeforeUnload.bind(this);
    this.handleResume = this.handleResume.bind(this);
    this.handleVisibilityChange = this.handleVisibilityChange.bind(this);

    window.addEventListener("beforeunload", this.handleBeforeUnload);
    window.addEventListener("pageshow", this.handleResume);
    window.addEventListener("online", this.handleResume);
    document.addEventListener("visibilitychange", this.handleVisibilityChange);
  }

  getDisplayName(playerId, rawName, slotIndex) {
    const trimmed = typeof rawName === "string" ? rawName.trim() : "";
    if (trimmed) return trimmed.slice(0, 14);
    return `Rider ${slotIndex + 1}`;
  }

  setLocalName(name) {
    const cleaned = String(name || "").trim().slice(0, 14);
    this.localName = cleaned;
    try {
      if (cleaned) {
        localStorage.setItem(NAME_STORAGE_KEY, cleaned);
      } else {
        localStorage.removeItem(NAME_STORAGE_KEY);
      }
    } catch {
      // Ignore storage errors
    }
    if (this.active) {
      this.broadcastPresence();
      this.emitPlayersChanged();
    }
  }

  getLocalName() {
    return this.localName;
  }

  getMountainSeed() {
    if (!this.active || !this.roomCode) {
      return this.roomSeed;
    }
    return hashStringToSeed(`${this.roomCode}:r${this.round}`);
  }

  getShareLink() {
    if (!this.roomCode) return "";
    return buildJoinLink(this.roomCode);
  }

  hostRoom() {
    const code = generateJoinCode();
    return this.joinRoom(code, { isHost: true });
  }

  setConnectionState(nextState) {
    if (this.connectionState === nextState) return;
    this.connectionState = nextState;
    this.callbacks.onConnectionStateChanged?.(this.connectionState, this.roomCode);
    this.emitPlayersChanged();
  }

  joinRoom(rawCode, { isHost = false } = {}) {
    const code = normalizeJoinCode(rawCode);
    if (code.length < 4) {
      return { ok: false, error: "Enter a valid join code (at least 4 characters)." };
    }

    if (this.active && this.roomCode === code) {
      return { ok: true, code };
    }

    this.leaveRoom({ silent: true });

    this.roomCode = code;
    this.isHost = Boolean(isHost);
    this.round = 1;
    this.localJoinedAt = Date.now();
    this.active = true;
    this.connectionState = "connecting";
    this.peers.clear();
    this.recomputeSlots();

    // Update URL cleanly so refreshing or copying the address bar keeps the room
    try {
      const url = new URL(window.location.href);
      url.searchParams.set("join", code);
      window.history.replaceState({}, "", url.toString());
    } catch {
      // Ignore history API errors
    }

    // 1. Same-browser fast local transport (instant multi-tab sync)
    if (typeof BroadcastChannel !== "undefined") {
      try {
        this.channel = new BroadcastChannel(`snowboard-pose-room-${code}`);
        this.channel.onmessage = (event) => {
          this.handleIncomingMessage(event.data, "broadcast");
        };
      } catch (error) {
        console.warn("BroadcastChannel unavailable:", error);
        this.channel = null;
      }
    }

    // 2. Network transport: try own server WebSocket relay first, auto-fallback to WSS MQTT
    const ownRelayUrl = getOwnRelayUrl(code);
    if (ownRelayUrl) {
      this.connectDirectRelay(ownRelayUrl, code);
    } else {
      this.connectMqttFallback(code);
    }

    this.callbacks.onConnectionStateChanged?.(this.connectionState, code);

    // Announce immediately + keep presence alive
    this.broadcastPresence();
    this.heartbeatInterval = setInterval(() => {
      this.broadcastPresence();
    }, HEARTBEAT_INTERVAL_MS);

    this.cleanupInterval = setInterval(() => {
      this.pruneStalePeers();
    }, 2500);

    this.emitPlayersChanged();
    return { ok: true, code };
  }

  connectDirectRelay(url, code, isReconnect = false) {
    if (!this.active || this.roomCode !== code) return;
    this.cleanupDirectWs();

    let settled = false;
    try {
      const ws = new WebSocket(url);
      this.directWs = ws;

      const probeTimer = setTimeout(() => {
        if (!settled && !this.directWsConnected && this.directWs === ws) {
          settled = true;
          this.cleanupDirectWs();
          if (!isReconnect) {
            // Own server WS proxy not enabled yet — seamlessly use mobile-safe WSS MQTT
            this.connectMqttFallback(code);
          } else {
            this.scheduleDirectWsReconnect(url, code);
          }
        }
      }, 2200);

      ws.onopen = () => {
        if (this.directWs !== ws || !this.active || this.roomCode !== code) {
          ws.close();
          return;
        }
        settled = true;
        clearTimeout(probeTimer);
        this.directWsConnected = true;
        this.setConnectionState("connected");
        this.broadcastPresence();
        setTimeout(() => this.broadcastPresence(), 350);
      };

      ws.onmessage = (event) => {
        if (this.directWs !== ws || !this.active) return;
        try {
          const parsed = JSON.parse(event.data);
          this.handleIncomingMessage(parsed, "ws");
        } catch {
          // Ignore invalid JSON
        }
      };

      ws.onerror = () => {
        // Handled in onclose
      };

      ws.onclose = () => {
        clearTimeout(probeTimer);
        if (this.directWs !== ws) return;
        const wasConnected = this.directWsConnected;
        this.cleanupDirectWs();

        if (!this.active || this.roomCode !== code) return;

        if (!wasConnected && !isReconnect && !settled) {
          settled = true;
          // Server /snowboard/ws not configured in nginx yet — immediately fall back to WSS MQTT!
          this.connectMqttFallback(code);
        } else if (wasConnected || isReconnect) {
          this.setConnectionState("reconnecting");
          this.scheduleDirectWsReconnect(url, code);
        }
      };
    } catch {
      this.connectMqttFallback(code);
    }
  }

  scheduleDirectWsReconnect(url, code) {
    if (!this.active || this.roomCode !== code || this.directWsReconnectTimer) return;
    this.directWsReconnectTimer = setTimeout(() => {
      this.directWsReconnectTimer = null;
      this.connectDirectRelay(url, code, true);
    }, 1200);
  }

  cleanupDirectWs() {
    this.directWsConnected = false;
    if (this.directWsReconnectTimer) {
      clearTimeout(this.directWsReconnectTimer);
      this.directWsReconnectTimer = null;
    }
    if (this.directWs) {
      const ws = this.directWs;
      this.directWs = null;
      try {
        ws.onopen = null;
        ws.onmessage = null;
        ws.onerror = null;
        ws.onclose = null;
        ws.close();
      } catch {
        // Ignore
      }
    }
  }

  connectMqttFallback(code) {
    if (!this.active || this.roomCode !== code || this.mqttClient) return;

    const topic = `andywarr-snowboard-pose/v1/${code}`;
    const clientId = `sb-${this.localId}-${Math.random().toString(36).slice(2, 6)}`;

    this.mqttClient = new MqttWsClient({
      urls: MQTT_BROKER_URLS,
      topic,
      clientId,
      onOpen: () => {
        if (!this.active || this.roomCode !== code) return;
        this.mqttConnected = true;
        this.setConnectionState("connected");
        // Send presence immediately + follow-up once subscription settles on broker
        this.broadcastPresence();
        setTimeout(() => this.broadcastPresence(), 350);
      },
      onClose: () => {
        this.mqttConnected = false;
        if (this.active && this.roomCode === code) {
          this.setConnectionState("reconnecting");
        }
      },
      onMessage: (data) => {
        this.handleIncomingMessage(data, "mqtt");
      },
    });
    this.mqttClient.connect();
  }

  handleVisibilityChange() {
    if (document.visibilityState === "visible") {
      this.handleResume();
    }
  }

  handleResume() {
    if (!this.active || !this.roomCode) return;

    // On iOS/Android, switching apps to text an invite link suspends WebSockets.
    // Re-verify connectivity and announce presence immediately on return!
    if (this.mqttClient) {
      this.mqttClient.ensureConnected();
    } else if (this.directWs) {
      if (this.directWs.readyState !== WebSocket.OPEN && this.directWs.readyState !== WebSocket.CONNECTING) {
        const url = getOwnRelayUrl(this.roomCode);
        if (url) this.connectDirectRelay(url, this.roomCode, true);
      }
    }

    this.broadcastPresence();
    setTimeout(() => {
      if (this.active) this.broadcastPresence();
    }, 450);
  }

  leaveRoom({ silent = false } = {}) {
    if (this.active) {
      this.sendRaw({
        type: "leave",
        senderId: this.localId,
      });
    }

    if (this.heartbeatInterval) {
      clearInterval(this.heartbeatInterval);
      this.heartbeatInterval = null;
    }
    if (this.cleanupInterval) {
      clearInterval(this.cleanupInterval);
      this.cleanupInterval = null;
    }

    if (this.channel) {
      try {
        this.channel.close();
      } catch {
        // Ignore
      }
      this.channel = null;
    }

    this.cleanupDirectWs();

    if (this.mqttClient) {
      const ref = this.mqttClient;
      this.mqttClient = null;
      this.mqttConnected = false;
      ref.close();
    }

    this.peers.clear();
    this.active = false;
    this.roomCode = null;
    this.isHost = false;
    this.round = 1;
    this.localColorIndex = 0;
    this.localSlotIndex = 0;
    this.connectionState = "idle";
    this.roomSeed = hashStringToSeed(`solo-${Date.now()}-${Math.random()}`);

    try {
      const url = new URL(window.location.href);
      if (url.searchParams.has("join")) {
        url.searchParams.delete("join");
        window.history.replaceState({}, "", url.toString());
      }
    } catch {
      // Ignore
    }

    if (!silent) {
      this.callbacks.onConnectionStateChanged?.("idle", null);
      this.emitPlayersChanged();
    }
  }

  handleBeforeUnload() {
    if (this.active) {
      this.sendRaw({
        type: "leave",
        senderId: this.localId,
      });
    }
  }

  sendRaw(payload) {
    if (!this.active) return;

    if (this.channel) {
      try {
        this.channel.postMessage(payload);
      } catch {
        // Ignore closed channel
      }
    }

    if (this.directWsConnected && this.directWs && this.directWs.readyState === WebSocket.OPEN) {
      try {
        this.directWs.send(JSON.stringify(payload));
      } catch {
        // Ignore transient errors
      }
    }

    if (this.mqttClient && this.mqttConnected) {
      this.mqttClient.publish(payload);
    }
  }

  broadcastPresence() {
    if (!this.active) return;
    this.sendRaw({
      type: "hello",
      senderId: this.localId,
      name: this.localName,
      joinedAt: this.localJoinedAt,
      isHost: this.isHost,
      status: this.localStatus,
      round: this.round,
      score: this.localScore,
      distanceMeters: this.localDistanceMeters,
    });
  }

  setLocalStatus(
    status,
    { score = this.localScore, distanceMeters = this.localDistanceMeters, round = this.round } = {}
  ) {
    const prevStatus = this.localStatus;
    this.localStatus = status;
    this.localScore = score;
    this.localDistanceMeters = distanceMeters;
    this.round = round;

    if (!this.active) return;

    if (prevStatus !== status) {
      this.broadcastPresence();
      this.emitPlayersChanged();
    }
  }

  announceRunStart(round) {
    this.round = round;
    if (!this.active) return;
    this.sendRaw({
      type: "run_start",
      senderId: this.localId,
      round: this.round,
      name: this.localName,
    });
  }

  broadcastRiderState(state, force = false) {
    if (!this.active) return;
    const now = performance.now();
    // ~18-20 Hz streaming updates (52ms) keeps mobile WebSockets smooth & lightweight
    if (!force && now - this.lastStateBroadcastAt < 52) {
      return;
    }
    this.lastStateBroadcastAt = now;
    this.sendSeq += 1;
    this.localScore = state.score ?? this.localScore;
    this.localDistanceMeters = state.distanceMeters ?? this.localDistanceMeters;

    this.sendRaw({
      type: "state",
      senderId: this.localId,
      seq: this.sendSeq,
      round: this.round,
      status: this.localStatus,
      wx: Math.round(state.worldX * 10) / 10,
      wy: Math.round(state.worldY * 10) / 10,
      vx: Math.round(state.vx * 10) / 10,
      vy: Math.round(state.vy * 10) / 10,
      a: Math.round(state.boardAngle * 1000) / 1000,
      l: Math.round(state.lean * 100) / 100,
      sr: Math.round(state.speedRatio * 100) / 100,
      ci: Math.round(state.carveIntensity * 100) / 100,
      br: state.isBraking ? 1 : 0,
      tk: state.isTucking ? 1 : 0,
      cr: state.crashed ? 1 : 0,
      ct: Math.round((state.crashTimer || 0) * 100) / 100,
      cs: Math.round((state.crashSpin || 0) * 100) / 100,
      z: Math.round((state.airHeight || 0) * 10) / 10,
      sp: Math.round((state.spinAngle || 0) * 1000) / 1000,
      sc: this.localScore,
      dm: this.localDistanceMeters,
    });
  }

  handleIncomingMessage(msg, transport) {
    if (!this.active || !msg || typeof msg !== "object") return;
    const senderId = msg.senderId;
    if (!senderId || senderId === this.localId) return;

    if (msg.type === "leave") {
      this.removePeer(senderId);
      return;
    }

    const now = Date.now();
    let peer = this.peers.get(senderId);
    const isNew = !peer;

    if (!peer) {
      peer = {
        id: senderId,
        name: "",
        joinedAt: typeof msg.joinedAt === "number" ? msg.joinedAt : now,
        isHost: Boolean(msg.isHost),
        status: msg.status || "lobby",
        round: typeof msg.round === "number" ? msg.round : 1,
        score: 0,
        distanceMeters: 0,
        colorIndex: 1,
        slotIndex: 1,
        lastSeen: now,
        lastSeq: 0,
        transport,
        state: null,
      };
      this.peers.set(senderId, peer);
    }

    peer.lastSeen = now;
    peer.transport = transport;

    if (msg.type === "hello") {
      const statusChanged = peer.status !== (msg.status || peer.status);
      const nameChanged = peer.name !== (msg.name || "");
      peer.name = typeof msg.name === "string" ? msg.name.slice(0, 14) : peer.name;
      if (typeof msg.joinedAt === "number") peer.joinedAt = msg.joinedAt;
      peer.isHost = Boolean(msg.isHost);
      peer.status = msg.status || peer.status;
      if (typeof msg.score === "number") peer.score = msg.score;
      if (typeof msg.distanceMeters === "number") peer.distanceMeters = msg.distanceMeters;
      if (typeof msg.round === "number" && msg.round > this.round) {
        this.round = msg.round;
      }

      this.recomputeSlots();

      if (isNew) {
        // Reply immediately so the newcomer sees us right away
        this.broadcastPresence();
        this.callbacks.onPlayerJoined?.(this.formatPlayerSummary(peer));
        this.emitPlayersChanged();
      } else if (statusChanged || nameChanged) {
        this.emitPlayersChanged();
      }
      return;
    }

    if (msg.type === "run_start") {
      if (typeof msg.round === "number" && msg.round > this.round) {
        this.round = msg.round;
      }
      peer.status = "countdown";
      this.recomputeSlots();
      this.callbacks.onRunStarted?.({
        player: this.formatPlayerSummary(peer),
        round: this.round,
      });
      this.emitPlayersChanged();
      return;
    }

    if (msg.type === "state") {
      if (typeof msg.seq === "number" && msg.seq <= peer.lastSeq) {
        return;
      }
      if (typeof msg.seq === "number") {
        peer.lastSeq = msg.seq;
      }

      const prevStatus = peer.status;
      const wasCrashed = Boolean(peer.state?.crashed);
      peer.status = msg.status || (msg.cr ? "crashed" : "riding");
      if (typeof msg.sc === "number") peer.score = msg.sc;
      if (typeof msg.dm === "number") peer.distanceMeters = msg.dm;
      if (typeof msg.round === "number" && msg.round > this.round) {
        this.round = msg.round;
      }

      peer.state = {
        worldX: Number(msg.wx) || 0,
        worldY: Number(msg.wy) || 0,
        vx: Number(msg.vx) || 0,
        vy: Number(msg.vy) || 0,
        boardAngle: Number(msg.a) || 0,
        lean: Number(msg.l) || 0,
        speedRatio: Number(msg.sr) || 0,
        carveIntensity: Number(msg.ci) || 0,
        isBraking: Boolean(msg.br),
        isTucking: Boolean(msg.tk),
        crashed: Boolean(msg.cr),
        crashTimer: Number(msg.ct) || 0,
        crashSpin: Number(msg.cs) || 0,
        airHeight: Number(msg.z) || 0,
        spinAngle: Number(msg.sp) || 0,
        receivedAt: performance.now(),
      };

      if (isNew) {
        this.recomputeSlots();
        this.broadcastPresence();
        this.callbacks.onPlayerJoined?.(this.formatPlayerSummary(peer));
        this.emitPlayersChanged();
      } else if (prevStatus !== peer.status) {
        this.emitPlayersChanged();
      }

      if (!wasCrashed && peer.state.crashed) {
        this.callbacks.onRemoteCrash?.(this.formatPlayerSummary(peer), peer.state);
      }

      this.callbacks.onRemoteState?.(this.formatPlayerSummary(peer), peer.state);
    }
  }

  removePeer(playerId) {
    const peer = this.peers.get(playerId);
    if (!peer) return;
    const summary = this.formatPlayerSummary(peer);
    this.peers.delete(playerId);
    this.recomputeSlots();
    this.callbacks.onPlayerLeft?.(summary);
    this.emitPlayersChanged();
  }

  pruneStalePeers() {
    if (!this.active) return;
    const now = Date.now();
    for (const [id, peer] of this.peers.entries()) {
      if (now - peer.lastSeen > PEER_TIMEOUT_MS) {
        this.removePeer(id);
      }
    }
  }

  recomputeSlots() {
    const all = [
      {
        id: this.localId,
        isHost: this.isHost,
        joinedAt: this.localJoinedAt,
      },
      ...Array.from(this.peers.values()).map((p) => ({
        id: p.id,
        isHost: p.isHost,
        joinedAt: p.joinedAt,
      })),
    ];

    all.sort((a, b) => {
      if (a.isHost !== b.isHost) return a.isHost ? -1 : 1;
      if (a.joinedAt !== b.joinedAt) return a.joinedAt - b.joinedAt;
      return a.id.localeCompare(b.id);
    });

    all.forEach((entry, index) => {
      const colorIdx = index % PLAYER_PALETTES.length;
      if (entry.id === this.localId) {
        this.localColorIndex = colorIdx;
        this.localSlotIndex = index;
      } else {
        const peer = this.peers.get(entry.id);
        if (peer) {
          peer.colorIndex = colorIdx;
          peer.slotIndex = index;
        }
      }
    });
  }

  formatPlayerSummary(peer) {
    const palette = PLAYER_PALETTES[peer.colorIndex % PLAYER_PALETTES.length];
    return {
      id: peer.id,
      name: this.getDisplayName(peer.id, peer.name, peer.slotIndex),
      colorIndex: peer.colorIndex,
      color: palette.dot,
      slotIndex: peer.slotIndex,
      isHost: peer.isHost,
      isLocal: false,
      status: peer.status,
      score: peer.score,
      distanceMeters: peer.distanceMeters,
    };
  }

  getLocalSummary() {
    const slot = this.localSlotIndex || 0;
    const palette = PLAYER_PALETTES[this.localColorIndex % PLAYER_PALETTES.length];
    return {
      id: this.localId,
      name: this.getDisplayName(this.localId, this.localName, slot),
      colorIndex: this.localColorIndex,
      color: palette.dot,
      slotIndex: slot,
      isHost: this.isHost,
      isLocal: true,
      status: this.localStatus,
      score: this.localScore,
      distanceMeters: this.localDistanceMeters,
    };
  }

  getAllPlayers() {
    if (!this.active) {
      return [this.getLocalSummary()];
    }
    const list = [
      this.getLocalSummary(),
      ...Array.from(this.peers.values()).map((p) => this.formatPlayerSummary(p)),
    ];
    list.sort((a, b) => a.slotIndex - b.slotIndex);
    return list;
  }

  getRemoteCount() {
    return this.peers.size;
  }

  getActiveRidingPeers() {
    const riding = [];
    for (const peer of this.peers.values()) {
      if (peer.status === "riding" && peer.state && !peer.state.crashed) {
        riding.push(peer);
      }
    }
    return riding;
  }

  computeSpawnPosition() {
    if (!this.active) {
      return { worldX: 0, worldY: 0, joinedMidRun: false };
    }

    const activePeers = this.getActiveRidingPeers();
    const slot = this.localSlotIndex || 0;

    if (activePeers.length > 0) {
      activePeers.sort((a, b) => b.state.worldY - a.state.worldY);
      const anchor = activePeers[0].state;
      const side = slot % 2 === 0 ? -1 : 1;
      const offsetX = side * (62 + Math.floor(slot / 2) * 44);
      return {
        worldX: anchor.worldX + offsetX,
        worldY: Math.max(0, anchor.worldY - 24),
        joinedMidRun: true,
      };
    }

    const totalPlayers = Math.max(1, this.peers.size + 1);
    const spacing = 64;
    const startX = (slot - (totalPlayers - 1) / 2) * spacing;
    return {
      worldX: startX,
      worldY: 0,
      joinedMidRun: false,
    };
  }

  emitPlayersChanged() {
    this.callbacks.onPlayersChanged?.(this.getAllPlayers());
  }
}
