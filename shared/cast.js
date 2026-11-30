/**
 * Couch Arcade — TV Casting & Presentation API Helper (shared/cast.js)
 * Enables low-latency TV display launching via:
 *  1) Google Cast Sender SDK (when window.COUCH_CAST_APP_ID is configured with a Custom Web Receiver)
 *  2) W3C Presentation API (Chrome / Android / secondary display / Chromecast receiver URL)
 *  3) Local Fullscreen + WakeLock TV Mode fallback (for HDMI / TV browsers / screen mirroring)
 */
(function (global) {
  'use strict';

  let activePresentation = null;
  let castSdkReady = false;

  function getReceiverUrl(targetUrl) {
    const base = new URL('tv-receiver.html', global.location.href);
    if (targetUrl) {
      base.searchParams.set('target', targetUrl);
    }
    return base.toString();
  }

  function hasPresentationApi() {
    return typeof global.PresentationRequest === 'function';
  }

  function hasCastConfig() {
    return Boolean(global.COUCH_CAST_APP_ID && String(global.COUCH_CAST_APP_ID).trim());
  }

  function initCastSenderIfConfigured() {
    if (!hasCastConfig() || castSdkReady) return;
    if (document.getElementById('ca-cast-sender-sdk')) return;

    global.__onGCastApiAvailable = (isAvailable) => {
      if (!isAvailable || !global.cast || !global.cast.framework) return;
      try {
        const ctx = global.cast.framework.CastContext.getInstance();
        ctx.setOptions({
          receiverApplicationId: String(global.COUCH_CAST_APP_ID).trim(),
          autoJoinPolicy: global.chrome && global.chrome.cast
            ? global.chrome.cast.AutoJoinPolicy.ORIGIN_SCOPED
            : 'origin_scoped',
        });
        castSdkReady = true;
      } catch (e) {}
    };

    const s = document.createElement('script');
    s.id = 'ca-cast-sender-sdk';
    s.src = 'https://www.gstatic.com/cv/js/sender/v1/cast_sender.js?loadCastFramework=1';
    s.async = true;
    document.head.appendChild(s);
  }

  async function castUrlToTv(targetUrl) {
    // 1. Try Google Cast Web Receiver if user registered a Cast App ID
    if (castSdkReady && global.cast && global.cast.framework) {
      try {
        const ctx = global.cast.framework.CastContext.getInstance();
        await ctx.requestSession();
        const session = ctx.getCurrentSession();
        if (session) {
          await session.sendMessage('urn:x-cast:com.coucharcade.tv', {
            type: 'LOAD_URL',
            url: targetUrl,
          });
          return { ok: true, method: 'google-cast' };
        }
      } catch (err) {
        if (err === 'cancel') return { ok: false, cancelled: true };
      }
    }

    // 2. Try standard W3C Presentation API (Chromecast / external display in Chrome)
    if (hasPresentationApi()) {
      try {
        const req = new global.PresentationRequest([getReceiverUrl(targetUrl), targetUrl]);
        const conn = await req.start();
        activePresentation = conn;
        conn.addEventListener('close', () => {
          if (activePresentation === conn) activePresentation = null;
        });
        return { ok: true, method: 'presentation-api', connection: conn };
      } catch (err) {
        if (err && err.name === 'AbortError') return { ok: false, cancelled: true };
        return { ok: false, error: (err && err.message) || 'No Cast receiver found.' };
      }
    }

    return { ok: false, unsupported: true };
  }

  function injectStyles() {
    if (document.getElementById('ca-cast-styles')) return;
    const style = document.createElement('style');
    style.id = 'ca-cast-styles';
    style.textContent = `
      .ca-cast-backdrop {
        position: fixed; inset: 0; z-index: 9998;
        background: rgba(24, 20, 42, 0.72);
        backdrop-filter: blur(5px);
        display: flex; align-items: center; justify-content: center;
        padding: 16px;
        font-family: 'Nunito', system-ui, sans-serif;
      }
      .ca-cast-modal {
        width: min(560px, 100%);
        background: #fffdf7; color: #1e1b2e;
        border: 3.5px solid #1e1b2e; border-radius: 26px;
        box-shadow: 0 10px 0 #1e1b2e, 0 22px 45px rgba(0,0,0,0.35);
        overflow: hidden;
      }
      .ca-cast-head {
        display: flex; align-items: center; justify-content: space-between;
        padding: 16px 20px;
        background: linear-gradient(135deg, #38bdf8 0%, #6366f1 100%);
        color: #fff;
        border-bottom: 3px solid #1e1b2e;
      }
      .ca-cast-head h2 {
        margin: 0; font-family: 'Fredoka', system-ui, sans-serif; font-size: 1.35rem;
      }
      .ca-cast-body { padding: 18px 20px; display: flex; flex-direction: column; gap: 12px; }
      .ca-cast-card {
        background: #f8fafc; border: 2.5px solid #1e1b2e; border-radius: 16px; padding: 12px 14px;
      }
      .ca-cast-card h3 {
        margin: 0 0 4px; font-family: 'Fredoka', system-ui, sans-serif; font-size: 1rem;
      }
      .ca-cast-card p { margin: 0; font-size: 0.86rem; font-weight: 700; color: #475569; line-height: 1.4; }
      .ca-cast-actions { display: flex; gap: 10px; flex-wrap: wrap; margin-top: 6px; }
      .ca-cast-btn {
        border: 2.5px solid #1e1b2e; border-radius: 14px; padding: 10px 16px;
        font-family: 'Fredoka', system-ui, sans-serif; font-size: 0.94rem; font-weight: 700;
        cursor: pointer; box-shadow: 0 3px 0 #1e1b2e; background: #fff; color: #1e1b2e;
      }
      .ca-cast-btn.primary { background: #fde047; }
      .ca-cast-btn.cast { background: #38bdf8; color: #fff; }
      .ca-cast-btn:active { transform: translateY(2px); box-shadow: 0 1px 0 #1e1b2e; }
      .ca-cast-status { font-size: 0.84rem; font-weight: 800; color: #0f766e; min-height: 18px; }
    `;
    document.head.appendChild(style);
  }

  function openCastModal(opts = {}) {
    injectStyles();
    initCastSenderIfConfigured();
    const existing = document.getElementById('ca-cast-backdrop');
    if (existing) existing.remove();

    const targetUrl = opts.targetUrl || (() => {
      const u = new URL(global.location.href);
      u.searchParams.set('tv', '1');
      return u.toString();
    })();

    const backdrop = document.createElement('div');
    backdrop.id = 'ca-cast-backdrop';
    backdrop.className = 'ca-cast-backdrop';
    backdrop.setAttribute('role', 'dialog');
    backdrop.setAttribute('aria-modal', 'true');

    const close = () => backdrop.remove();
    backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });

    const canNativeCast = hasCastConfig() || hasPresentationApi();
    backdrop.innerHTML = `
      <div class="ca-cast-modal">
        <div class="ca-cast-head">
          <h2>📺 Cast Couch Arcade to Your TV</h2>
          <button type="button" class="ca-cast-btn" id="ca-cast-close" style="padding:4px 11px;">✕</button>
        </div>
        <div class="ca-cast-body">
          <div class="ca-cast-card">
            <h3>⚡ Option 1 — Native TV Receiver (Lowest Input Lag)</h3>
            <p>
              Runs the game directly on the TV/Chromecast at 60 fps instead of video-mirroring, so phone controllers connect over local Wi-Fi P2P (~5–15 ms).
            </p>
            <div class="ca-cast-actions">
              <button type="button" class="ca-cast-btn cast" id="ca-btn-native-cast" ${canNativeCast ? '' : 'disabled'}>
                📡 ${canNativeCast ? 'Cast to TV / External Display' : 'Use Chrome on Desktop/Android to Cast'}
              </button>
              <button type="button" class="ca-cast-btn" id="ca-btn-copy-tv">📋 Copy TV Receiver URL</button>
            </div>
            <div class="ca-cast-status" id="ca-cast-status"></div>
          </div>

          <div class="ca-cast-card">
            <h3>🖥️ Option 2 — Use This Screen as TV (HDMI / TV Browser / Mirror)</h3>
            <p>
              Turns this screen into a dedicated 5-slot TV display with QR code pairing, Fullscreen, and Screen WakeLock.
            </p>
            <div class="ca-cast-actions">
              <button type="button" class="ca-cast-btn primary" id="ca-btn-local-tv">📺 Enable TV Screen Mode Here</button>
              <button type="button" class="ca-cast-btn" id="ca-btn-tv-fs">⛶ Fullscreen</button>
            </div>
          </div>
        </div>
      </div>
    `;

    backdrop.querySelector('#ca-cast-close').addEventListener('click', close);
    const statusEl = backdrop.querySelector('#ca-cast-status');

    const nativeBtn = backdrop.querySelector('#ca-btn-native-cast');
    if (nativeBtn && canNativeCast) {
      nativeBtn.addEventListener('click', async () => {
        statusEl.textContent = 'Looking for Chromecast / external display...';
        const res = await castUrlToTv(targetUrl);
        if (res.ok) {
          statusEl.textContent = `✅ Casting via ${res.method}! Scan the QR code on your TV with phones.`;
        } else if (res.cancelled) {
          statusEl.textContent = 'Cast picker closed.';
        } else {
          statusEl.textContent = 'Tip: Open Chrome Menu → Cast → Cast Tab, or open the copied TV URL on your TV browser.';
        }
      });
    }

    backdrop.querySelector('#ca-btn-copy-tv').addEventListener('click', async () => {
      const receiverUrl = getReceiverUrl(targetUrl);
      try {
        await navigator.clipboard.writeText(receiverUrl);
        statusEl.textContent = '✓ TV Receiver URL copied! Open it on your TV browser or HDMI device.';
      } catch (e) {
        global.prompt('TV Receiver URL:', receiverUrl);
      }
    });

    backdrop.querySelector('#ca-btn-local-tv').addEventListener('click', () => {
      if (global.CouchRoom && global.CouchRoom.requestWakeLock) {
        global.CouchRoom.requestWakeLock();
      }
      if (typeof opts.onEnableTvMode === 'function') opts.onEnableTvMode();
      close();
    });

    backdrop.querySelector('#ca-btn-tv-fs').addEventListener('click', () => {
      const el = document.documentElement;
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
      else if (el.requestFullscreen) el.requestFullscreen().catch(() => {});
    });

    document.body.appendChild(backdrop);
  }

  initCastSenderIfConfigured();

  global.CouchCast = {
    hasPresentationApi,
    hasCastConfig,
    getReceiverUrl,
    castUrlToTv,
    openCastModal,
  };
})(window);
