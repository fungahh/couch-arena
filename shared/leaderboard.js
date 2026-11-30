/**
 * Couch Arcade — Per-Game Leaderboards System (shared/leaderboard.js)
 * - 100% client-only persistent storage (localStorage) + live P2P/Room score sync via RoomSync
 * - Supports every registered game in games-registry.js (and future plugins automatically!)
 * - Drop-in Cloud Adapter hook (setCloudAdapter) for Firebase Firestore or Supabase later
 * - Self-contained retro-Disney Leaderboards Modal with per-game tabs & backup Export/Import
 */
(function (global) {
  'use strict';

  const STORAGE_KEY = 'couch_arcade_leaderboards_v1';
  const MAX_ENTRIES_PER_GAME = 50;

  let cloudAdapter = null;
  const listeners = new Set();

  function loadAll() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (e) {
      return {};
    }
  }

  function saveAll(map) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
    } catch (e) {}
  }

  function getGameDef(gameId) {
    if (global.CouchGames && global.CouchGames.getById) {
      return global.CouchGames.getById(gameId);
    }
    return null;
  }

  function getBoardConfig(gameId) {
    const def = getGameDef(gameId);
    if (def && def.leaderboard) return def.leaderboard;
    return {
      metric: 'score',
      label: 'High Score',
      sort: 'desc',
      formatValue: (v) => `${Number(v || 0).toLocaleString()} pts`,
    };
  }

  function sortEntries(entries, gameId) {
    const cfg = getBoardConfig(gameId);
    const asc = cfg.sort === 'asc';
    return entries.slice().sort((a, b) => {
      const av = Number(a.value) || 0;
      const bv = Number(b.value) || 0;
      if (av !== bv) return asc ? av - bv : bv - av;
      // Tie-breaker: secondary value if provided, else earlier timestamp wins
      if (a.secondary !== undefined && b.secondary !== undefined && a.secondary !== b.secondary) {
        return cfg.secondarySort === 'asc'
          ? (a.secondary - b.secondary)
          : (b.secondary - a.secondary);
      }
      return (a.ts || 0) - (b.ts || 0);
    });
  }

  function notify(gameId) {
    listeners.forEach((fn) => {
      try { fn(gameId); } catch (e) {}
    });
  }

  function resolveCurrentIdentity(overrides = {}) {
    const acc = (global.CouchAccounts && global.CouchAccounts.getActiveAccount)
      ? global.CouchAccounts.getActiveAccount()
      : null;
    const savedName = (global.CouchRoom && global.CouchRoom.getSavedPlayerName)
      ? global.CouchRoom.getSavedPlayerName()
      : (localStorage.getItem('couch_arcade_name') || 'Player');
    return {
      playerName: String(overrides.playerName || (acc && acc.username) || savedName || 'Player').trim().slice(0, 18),
      avatar: overrides.avatar || (acc && acc.avatar) || '🎮',
      accountHandle: overrides.accountHandle !== undefined ? overrides.accountHandle : ((acc && acc.handle) || ''),
    };
  }

  /**
   * Submit a score for any game!
   * @param {Object} opts { gameId, value, secondary, detail, mode, playerName, avatar, accountHandle, room }
   */
  function submitScore(opts = {}) {
    const gameId = String(opts.gameId || '').trim().toLowerCase();
    if (!gameId) return null;
    const numVal = Number(opts.value);
    if (!Number.isFinite(numVal) || numVal <= 0) return null;

    const idInfo = resolveCurrentIdentity(opts);
    const entry = {
      id: opts.id || `${gameId}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
      gameId,
      playerName: idInfo.playerName,
      avatar: idInfo.avatar,
      accountHandle: idInfo.accountHandle,
      value: numVal,
      secondary: opts.secondary !== undefined ? Number(opts.secondary) : undefined,
      detail: String(opts.detail || '').slice(0, 48),
      mode: String(opts.mode || 'Standard').slice(0, 20),
      ts: opts.ts || Date.now(),
    };

    const all = loadAll();
    const list = Array.isArray(all[gameId]) ? all[gameId] : [];
    list.push(entry);
    all[gameId] = sortEntries(list, gameId).slice(0, MAX_ENTRIES_PER_GAME);
    saveAll(all);
    notify(gameId);

    // Share with room peers if RoomSync instance was passed
    if (opts.room && typeof opts.room.sendSignal === 'function') {
      try {
        opts.room.sendSignal({ type: 'LB_SYNC', gameId, entries: [entry] });
      } catch (e) {}
    }

    // Forward to optional Cloud Adapter (e.g. Firebase Firestore)
    if (cloudAdapter && typeof cloudAdapter.submitScore === 'function') {
      try {
        Promise.resolve(cloudAdapter.submitScore(entry)).catch(() => {});
      } catch (e) {}
    }

    const rank = all[gameId].findIndex((e) => e.id === entry.id) + 1;
    return { entry, rank, isRecord: rank === 1 };
  }

  function mergeRemoteEntries(gameId, remoteEntries) {
    if (!gameId || !Array.isArray(remoteEntries) || remoteEntries.length === 0) return false;
    const all = loadAll();
    const existing = Array.isArray(all[gameId]) ? all[gameId] : [];
    const byId = new Map();
    for (const e of existing) {
      if (e && e.id) byId.set(e.id, e);
    }
    let changed = false;
    for (const r of remoteEntries) {
      if (!r || !r.id || !Number.isFinite(Number(r.value))) continue;
      if (!byId.has(r.id)) {
        byId.set(r.id, {
          id: String(r.id).slice(0, 48),
          gameId,
          playerName: String(r.playerName || 'Player').slice(0, 18),
          avatar: String(r.avatar || '🎮').slice(0, 4),
          accountHandle: String(r.accountHandle || '').slice(0, 24),
          value: Number(r.value),
          secondary: r.secondary !== undefined ? Number(r.secondary) : undefined,
          detail: String(r.detail || '').slice(0, 48),
          mode: String(r.mode || 'Room').slice(0, 20),
          ts: Number(r.ts) || Date.now(),
        });
        changed = true;
      }
    }
    if (!changed) return false;
    all[gameId] = sortEntries(Array.from(byId.values()), gameId).slice(0, MAX_ENTRIES_PER_GAME);
    saveAll(all);
    notify(gameId);
    return true;
  }

  function getEntries(gameId, opts = {}) {
    const all = loadAll();
    const list = Array.isArray(all[gameId]) ? sortEntries(all[gameId], gameId) : [];
    const limit = opts.limit || MAX_ENTRIES_PER_GAME;
    return list.slice(0, limit);
  }

  function getTopEntry(gameId) {
    const list = getEntries(gameId, { limit: 1 });
    return list[0] || null;
  }

  function getPersonalBest(gameId) {
    const idInfo = resolveCurrentIdentity();
    const list = getEntries(gameId);
    return list.find((e) =>
      (idInfo.accountHandle && e.accountHandle === idInfo.accountHandle) ||
      e.playerName.toLowerCase() === idInfo.playerName.toLowerCase()
    ) || null;
  }

  async function refreshFromCloud(gameId) {
    if (!cloudAdapter || typeof cloudAdapter.fetchScores !== 'function') return getEntries(gameId);
    try {
      const remote = await cloudAdapter.fetchScores(gameId, MAX_ENTRIES_PER_GAME);
      if (Array.isArray(remote)) mergeRemoteEntries(gameId, remote);
    } catch (e) {}
    return getEntries(gameId);
  }

  function clearGame(gameId) {
    const all = loadAll();
    delete all[gameId];
    saveAll(all);
    notify(gameId);
  }

  function exportJson() {
    return JSON.stringify({ version: 1, exportedAt: Date.now(), boards: loadAll() }, null, 2);
  }

  function importJson(rawText) {
    const parsed = JSON.parse(rawText);
    const boards = (parsed && parsed.boards) ? parsed.boards : parsed;
    if (!boards || typeof boards !== 'object') return 0;
    let importedCount = 0;
    for (const [gid, list] of Object.entries(boards)) {
      if (Array.isArray(list) && mergeRemoteEntries(gid, list)) {
        importedCount += list.length;
      }
    }
    return importedCount;
  }

  function setCloudAdapter(adapter) {
    cloudAdapter = adapter && typeof adapter === 'object' ? adapter : null;
  }

  function onChange(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  function escapeHtml(s) {
    return String(s || '').replace(/[&<>"']/g, (m) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[m]));
  }

  function formatDate(ts) {
    try {
      const d = new Date(ts);
      return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    } catch (e) {
      return '';
    }
  }

  function injectModalStyles() {
    if (document.getElementById('ca-lb-styles')) return;
    const style = document.createElement('style');
    style.id = 'ca-lb-styles';
    style.textContent = `
      .ca-lb-backdrop {
        position: fixed; inset: 0; z-index: 9998;
        background: rgba(24, 20, 42, 0.72);
        backdrop-filter: blur(5px);
        display: flex; align-items: center; justify-content: center;
        padding: 16px;
        font-family: 'Nunito', system-ui, sans-serif;
      }
      .ca-lb-modal {
        width: min(760px, 100%);
        max-height: 88vh;
        display: flex; flex-direction: column;
        background: #fffdf7;
        color: #1e1b2e;
        border: 3.5px solid #1e1b2e;
        border-radius: 26px;
        box-shadow: 0 10px 0 #1e1b2e, 0 22px 45px rgba(0,0,0,0.35);
        overflow: hidden;
      }
      .ca-lb-header {
        display: flex; align-items: center; justify-content: space-between; gap: 12px;
        padding: 16px 20px;
        background: linear-gradient(135deg, #fde047 0%, #fb923c 100%);
        border-bottom: 3px solid #1e1b2e;
      }
      .ca-lb-header h2 {
        margin: 0;
        font-family: 'Fredoka', system-ui, sans-serif;
        font-size: 1.45rem; font-weight: 700;
      }
      .ca-lb-close {
        border: 2.5px solid #1e1b2e; background: #fff; color: #1e1b2e;
        border-radius: 12px; width: 38px; height: 38px;
        font-size: 1.1rem; font-weight: 800; cursor: pointer;
        box-shadow: 0 3px 0 #1e1b2e;
      }
      .ca-lb-close:active { transform: translateY(2px); box-shadow: 0 1px 0 #1e1b2e; }
      .ca-lb-tabs {
        display: flex; gap: 8px; flex-wrap: wrap;
        padding: 12px 18px;
        background: #fef9c3;
        border-bottom: 2.5px solid #1e1b2e;
      }
      .ca-lb-tab {
        border: 2.5px solid #1e1b2e; background: #ffffff; color: #1e1b2e;
        border-radius: 999px; padding: 7px 14px;
        font-family: 'Fredoka', system-ui, sans-serif;
        font-size: 0.9rem; font-weight: 700; cursor: pointer;
        box-shadow: 0 3px 0 #1e1b2e;
      }
      .ca-lb-tab.active {
        background: #1e1b2e; color: #fde047;
      }
      .ca-lb-body {
        padding: 16px 20px;
        overflow-y: auto;
        flex: 1;
      }
      .ca-lb-meta-row {
        display: flex; align-items: center; justify-content: space-between;
        flex-wrap: wrap; gap: 10px;
        margin-bottom: 12px;
        font-size: 0.86rem; font-weight: 800; color: #5b5575;
      }
      .ca-lb-table {
        width: 100%; border-collapse: separate; border-spacing: 0 8px;
      }
      .ca-lb-row {
        background: #ffffff;
        box-shadow: 0 3px 0 #1e1b2e;
      }
      .ca-lb-row.me {
        background: #dcfce7;
      }
      .ca-lb-row td {
        padding: 10px 12px;
        border-top: 2.5px solid #1e1b2e;
        border-bottom: 2.5px solid #1e1b2e;
        font-weight: 800;
      }
      .ca-lb-row td:first-child {
        border-left: 2.5px solid #1e1b2e;
        border-radius: 14px 0 0 14px;
        width: 56px; text-align: center;
        font-family: 'Fredoka', system-ui, sans-serif; font-size: 1.05rem;
      }
      .ca-lb-row td:last-child {
        border-right: 2.5px solid #1e1b2e;
        border-radius: 0 14px 14px 0;
        text-align: right;
      }
      .ca-lb-score {
        font-family: 'Fredoka', system-ui, sans-serif;
        font-size: 1.05rem; color: #0f766e;
      }
      .ca-lb-detail {
        display: block; font-size: 0.75rem; font-weight: 700; color: #5b5575;
      }
      .ca-lb-empty {
        text-align: center; padding: 34px 16px;
        background: #f8fafc; border: 2.5px dashed #94a3b8;
        border-radius: 18px; color: #5b5575; font-weight: 800;
      }
      .ca-lb-footer {
        display: flex; align-items: center; justify-content: space-between;
        flex-wrap: wrap; gap: 8px;
        padding: 12px 18px;
        background: #f8fafc;
        border-top: 2.5px solid #1e1b2e;
      }
      .ca-lb-btn {
        border: 2px solid #1e1b2e; background: #fff; color: #1e1b2e;
        border-radius: 12px; padding: 6px 12px;
        font-family: 'Fredoka', system-ui, sans-serif;
        font-size: 0.84rem; font-weight: 700; cursor: pointer;
        box-shadow: 0 2px 0 #1e1b2e;
      }
      .ca-lb-btn:active { transform: translateY(1px); }
    `;
    document.head.appendChild(style);
  }

  function openModal(opts = {}) {
    injectModalStyles();
    const existing = document.getElementById('ca-lb-backdrop');
    if (existing) existing.remove();

    const games = (global.CouchGames && global.CouchGames.getAll) ? global.CouchGames.getAll() : [];
    let activeGameId = opts.gameId || (games[0] && games[0].id) || 'wonder-tetris';

    const backdrop = document.createElement('div');
    backdrop.id = 'ca-lb-backdrop';
    backdrop.className = 'ca-lb-backdrop';
    backdrop.setAttribute('role', 'dialog');
    backdrop.setAttribute('aria-modal', 'true');

    const close = () => {
      document.removeEventListener('keydown', onKey);
      backdrop.remove();
    };
    const onKey = (e) => {
      if (e.key === 'Escape') close();
    };
    document.addEventListener('keydown', onKey);
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) close();
    });

    function render() {
      const def = getGameDef(activeGameId);
      const cfg = getBoardConfig(activeGameId);
      const entries = getEntries(activeGameId, { limit: 25 });
      const me = resolveCurrentIdentity();
      const cloudLabel = cloudAdapter ? '☁️ Cloud + Local Sync' : '💾 Local + Live Room Sync (Firebase-Ready)';

      const tabsHtml = games.map((g) => {
        const icon = (g.roomFlair && g.roomFlair.icon) || '🎮';
        const isAct = g.id === activeGameId;
        return `<button type="button" class="ca-lb-tab ${isAct ? 'active' : ''}" data-gid="${escapeHtml(g.id)}">${icon} ${escapeHtml(g.title)}</button>`;
      }).join('');

      let rowsHtml = '';
      if (!entries.length) {
        rowsHtml = `
          <div class="ca-lb-empty">
            <div style="font-size:2rem; margin-bottom:6px;">🏆</div>
            No scores recorded for <strong>${escapeHtml((def && def.title) || activeGameId)}</strong> yet!<br/>
            Finish a match to claim the #1 spot on this leaderboard.
          </div>
        `;
      } else {
        rowsHtml = `<table class="ca-lb-table"><tbody>` + entries.map((e, i) => {
          const medal = i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : `#${i + 1}`;
          const isMe = (me.accountHandle && e.accountHandle === me.accountHandle) ||
            e.playerName.toLowerCase() === me.playerName.toLowerCase();
          const valStr = typeof cfg.formatValue === 'function'
            ? cfg.formatValue(e.value, e)
            : `${Number(e.value).toLocaleString()} pts`;
          return `
            <tr class="ca-lb-row ${isMe ? 'me' : ''}">
              <td>${medal}</td>
              <td>
                <span style="font-size:1.2rem; margin-right:6px;">${escapeHtml(e.avatar || '🎮')}</span>
                <span>${escapeHtml(e.playerName)}</span>
                ${isMe ? '<span style="margin-left:6px; font-size:0.72rem; background:#15803d; color:#fff; padding:2px 6px; border-radius:999px;">YOU</span>' : ''}
                <span class="ca-lb-detail">${escapeHtml(e.mode || 'Match')}${e.detail ? ' · ' + escapeHtml(e.detail) : ''} · ${formatDate(e.ts)}</span>
              </td>
              <td><span class="ca-lb-score">${escapeHtml(valStr)}</span></td>
            </tr>
          `;
        }).join('') + `</tbody></table>`;
      }

      backdrop.innerHTML = `
        <div class="ca-lb-modal">
          <div class="ca-lb-header">
            <h2>🏆 Couch Arcade Leaderboards</h2>
            <button type="button" class="ca-lb-close" id="ca-lb-close" aria-label="Close">✕</button>
          </div>
          <div class="ca-lb-tabs">${tabsHtml}</div>
          <div class="ca-lb-body">
            <div class="ca-lb-meta-row">
              <span>Ranked by: <strong>${escapeHtml(cfg.label || 'High Score')}</strong></span>
              <span>${cloudLabel}</span>
            </div>
            ${rowsHtml}
          </div>
          <div class="ca-lb-footer">
            <div style="display:flex; gap:8px; flex-wrap:wrap;">
              ${opts.room ? '<button type="button" class="ca-lb-btn" id="ca-lb-sync-room">📡 Sync with Room</button>' : ''}
              <button type="button" class="ca-lb-btn" id="ca-lb-export">⬇️ Export JSON</button>
              <button type="button" class="ca-lb-btn" id="ca-lb-import">⬆️ Import JSON</button>
            </div>
            <button type="button" class="ca-lb-btn" id="ca-lb-done" style="background:#fde047;">Done</button>
          </div>
        </div>
      `;

      backdrop.querySelector('#ca-lb-close').addEventListener('click', close);
      backdrop.querySelector('#ca-lb-done').addEventListener('click', close);

      backdrop.querySelectorAll('.ca-lb-tab').forEach((btn) => {
        btn.addEventListener('click', () => {
          activeGameId = btn.dataset.gid;
          render();
          refreshFromCloud(activeGameId).then(() => {
            if (document.getElementById('ca-lb-backdrop')) render();
          });
        });
      });

      const syncBtn = backdrop.querySelector('#ca-lb-sync-room');
      if (syncBtn && opts.room && typeof opts.room.syncLeaderboard === 'function') {
        syncBtn.addEventListener('click', () => {
          opts.room.syncLeaderboard(activeGameId);
          syncBtn.textContent = '✓ Shared with Room!';
          setTimeout(() => { if (syncBtn) syncBtn.textContent = '📡 Sync with Room'; }, 1600);
        });
      }

      backdrop.querySelector('#ca-lb-export').addEventListener('click', () => {
        const data = exportJson();
        const blob = new Blob([data], { type: 'application/json' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `couch-arcade-leaderboards.json`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1500);
      });

      backdrop.querySelector('#ca-lb-import').addEventListener('click', () => {
        const inp = document.createElement('input');
        inp.type = 'file';
        inp.accept = 'application/json,.json';
        inp.onchange = async () => {
          const f = inp.files && inp.files[0];
          if (!f) return;
          try {
            const text = await f.text();
            importJson(text);
            render();
          } catch (e) {
            alert('Could not read leaderboard JSON file.');
          }
        };
        inp.click();
      });
    }

    document.body.appendChild(backdrop);
    render();
    refreshFromCloud(activeGameId).then(() => {
      if (document.getElementById('ca-lb-backdrop')) render();
    });
  }

  global.CouchLeaderboard = {
    submitScore,
    mergeRemoteEntries,
    getEntries,
    getTopEntry,
    getPersonalBest,
    refreshFromCloud,
    clearGame,
    exportJson,
    importJson,
    setCloudAdapter,
    getCloudAdapter: () => cloudAdapter,
    onChange,
    openModal,
  };
})(window);
