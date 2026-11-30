/**
 * Couch Arcade — New Game Starter Template (games/_template/game.js)
 * Copy this folder to `games/<your-game-id>/` and register it in `games-registry.js`!
 *
 * Pre-wired with:
 * - RoomSync (WebRTC P2P UDP + WSS fallback + RTT latency + TV/Phone controller modes)
 * - CouchInput (Keyboard + Touch pointerdown + Hardware Gamepad API)
 * - CouchAccounts (Avatars, Achievements, Veteran Points)
 * - CouchLeaderboard (Local + Live Room P2P + Firebase-ready high scores)
 */
(function () {
  'use strict';

  const GAME_ID = 'my-new-game';      // Match `id` in games-registry.js
  const CODE_PREFIX = 'NG';           // Unique 1–2 letter prefix in games-registry.js

  const params = new URLSearchParams(window.location.search);
  const isHost = params.get('host') === '1' || !params.get('room');
  const tvMode = isHost && params.get('tv') === '1';
  const controllerMode = !isHost && params.get('controller') === '1';

  if (controllerMode) document.body.classList.add('controller-mode');

  const canvas = document.getElementById('stage');
  const ctx = canvas.getContext('2d');
  const hudScore = document.getElementById('hud-score');
  const hudNet = document.getElementById('hud-net');

  function resize() {
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
  }
  window.addEventListener('resize', resize);
  resize();

  // ---- 1. RoomSync Multiplayer ----
  const { RoomSync, PLAYER_COLORS } = window.CouchRoom;
  const remoteInputs = {};
  const state = { score: 0, players: {} };

  const room = new RoomSync({
    gameId: GAME_ID,
    codePrefix: CODE_PREFIX,
    maxPlayers: 5,
    roomCode: params.get('room') || '',
    isHost,
    tvMode,
    controllerMode,
    onStatusChange: (_st, label) => {
      hudNet.textContent = label;
    },
    onRosterChange: (roster) => {
      roster.forEach((p, i) => {
        if (!state.players[p.id]) {
          state.players[p.id] = {
            id: p.id,
            name: p.name,
            color: PLAYER_COLORS[i % PLAYER_COLORS.length].hex,
            x: canvas.width * (0.2 + 0.15 * i),
            y: canvas.height * 0.5,
          };
        }
      });
    },
    onMessage: (msg) => {
      if (msg.type === 'INPUT' && room.isHost) {
        remoteInputs[msg.senderId] = msg.input || {};
      } else if (msg.type === 'SNAP' && !room.isHost && msg.players) {
        state.players = msg.players;
        state.score = msg.score || 0;
      }
    },
  });

  if (tvMode || controllerMode) window.CouchRoom.requestWakeLock();
  room.connect();

  // ---- 2. Unified Input (Keyboard + Touch + Hardware Gamepad) ----
  const keys = {};
  window.addEventListener('keydown', (e) => { keys[e.code] = true; });
  window.addEventListener('keyup', (e) => { keys[e.code] = false; });

  const touchState = { left: false, right: false, action: false };
  function bindTouch(id, field) {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      window.CouchRoom.requestWakeLock();
      window.CouchInput.vibrate(12);
      el.classList.add('pressed');
      touchState[field] = true;
    }, { passive: false });
    const end = () => { el.classList.remove('pressed'); touchState[field] = false; };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
  }
  bindTouch('btn-left', 'left');
  bindTouch('btn-right', 'right');
  bindTouch('btn-action', 'action');

  const gpTracker = new window.CouchInput.GamepadTracker();

  function readMyInput() {
    const gp = gpTracker.pollMerged();
    const mx =
      (keys.ArrowRight || keys.KeyD || touchState.right || (gp && gp.right) ? 1 : 0) -
      (keys.ArrowLeft || keys.KeyA || touchState.left || (gp && gp.left) ? 1 : 0);
    const action = Boolean(keys.Space || touchState.action || (gp && (gp.a || gp.rtPressed)));
    return { mx, action };
  }

  // ---- 3. Submit Leaderboard Score Example (call when a round ends!) ----
  function onMatchFinished(finalScore) {
    if (window.CouchLeaderboard && finalScore > 0) {
      window.CouchLeaderboard.submitScore({
        gameId: GAME_ID,
        value: finalScore,
        detail: 'Completed Match',
        mode: tvMode ? 'TV Party' : 'Standard',
        room,
      });
    }
    if (window.CouchAccounts) {
      window.CouchAccounts.recordGamePlayed(GAME_ID);
    }
  }
  window.__templateFinishDemo = onMatchFinished;

  // ---- 4. 60fps Game Loop ----
  let lastTs = performance.now();
  let netAccum = 0;

  function loop(now) {
    const dt = Math.min(0.05, (now - lastTs) / 1000);
    lastTs = now;
    netAccum += dt;

    const myInput = readMyInput();

    if (room.isHost) {
      if (!tvMode) remoteInputs[room.myId] = myInput;
      for (const pl of Object.values(state.players)) {
        const inp = remoteInputs[pl.id] || {};
        pl.x = Math.max(30, Math.min(canvas.width - 30, pl.x + (inp.mx || 0) * 320 * dt));
        if (inp.action) state.score += Math.round(60 * dt);
      }
      if (netAccum >= 0.033) {
        netAccum = 0;
        room.sendRealtime({ type: 'SNAP', players: state.players, score: state.score });
      }
    } else if (netAccum >= 0.016) {
      netAccum = 0;
      room.sendRealtime({ type: 'INPUT', input: myInput });
    }

    hudScore.textContent = `Score: ${state.score}`;

    if (!controllerMode) {
      ctx.fillStyle = '#182644';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      for (const pl of Object.values(state.players)) {
        ctx.fillStyle = pl.color;
        ctx.beginPath();
        ctx.arc(pl.x, pl.y, 26, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#fffdf7';
        ctx.font = 'bold 14px Fredoka, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(pl.name, pl.x, pl.y - 34);
      }
    }

    requestAnimationFrame(loop);
  }

  requestAnimationFrame(loop);
})();
