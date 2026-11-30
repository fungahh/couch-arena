/**
 * Couch Arcade — Unified Input & Multi-Gamepad Manager (shared/input.js)
 * Normalizes Keyboard, Touch, and Hardware Gamepad API (Xbox, PlayStation, Switch Pro)
 * across the Main Menu, Game Rooms, and all Couch Arcade games.
 */
(function (global) {
  'use strict';

  const DEFAULT_DEADZONE = 0.24;

  function applyDeadzone(val, dz = DEFAULT_DEADZONE) {
    if (Math.abs(val) < dz) return 0;
    const sign = val < 0 ? -1 : 1;
    return sign * Math.min(1, (Math.abs(val) - dz) / (1 - dz));
  }

  function btnPressed(gp, idx) {
    const b = gp && gp.buttons && gp.buttons[idx];
    if (!b) return false;
    return Boolean(b.pressed || b.value > 0.5);
  }

  function btnValue(gp, idx) {
    const b = gp && gp.buttons && gp.buttons[idx];
    if (!b) return 0;
    return typeof b.value === 'number' ? b.value : (b.pressed ? 1 : 0);
  }

  function getConnectedGamepads() {
    if (typeof navigator === 'undefined' || !navigator.getGamepads) return [];
    try {
      return Array.from(navigator.getGamepads()).filter((g) => g && g.connected);
    } catch (e) {
      return [];
    }
  }

  function readGamepadState(gp, dz = DEFAULT_DEADZONE) {
    if (!gp) return null;
    const axes = gp.axes || [];
    const lx = applyDeadzone(axes[0] || 0, dz);
    const ly = applyDeadzone(axes[1] || 0, dz);
    const rx = applyDeadzone(axes[2] || 0, dz);
    const ry = applyDeadzone(axes[3] || 0, dz);

    const dUp = btnPressed(gp, 12);
    const dDown = btnPressed(gp, 13);
    const dLeft = btnPressed(gp, 14);
    const dRight = btnPressed(gp, 15);

    const up = dUp || ly < -0.5;
    const down = dDown || ly > 0.5;
    const left = dLeft || lx < -0.5;
    const right = dRight || lx > 0.5;

    return {
      index: gp.index,
      id: gp.id || `Controller ${gp.index + 1}`,
      lx,
      ly,
      rx,
      ry,
      dUp,
      dDown,
      dLeft,
      dRight,
      up,
      down,
      left,
      right,
      a: btnPressed(gp, 0),
      b: btnPressed(gp, 1),
      x: btnPressed(gp, 2),
      y: btnPressed(gp, 3),
      lb: btnPressed(gp, 4),
      rb: btnPressed(gp, 5),
      lt: btnValue(gp, 6),
      rt: btnValue(gp, 7),
      ltPressed: btnPressed(gp, 6),
      rtPressed: btnPressed(gp, 7),
      back: btnPressed(gp, 8),
      start: btnPressed(gp, 9),
      l3: btnPressed(gp, 10),
      r3: btnPressed(gp, 11),
      confirm: btnPressed(gp, 0) || btnPressed(gp, 9),
      cancel: btnPressed(gp, 1) || btnPressed(gp, 8),
    };
  }

  /**
   * Stateful Gamepad Poller with edge detection (justPressed / justReleased)
   * Works cleanly inside any game's requestAnimationFrame loop.
   */
  class GamepadTracker {
    constructor(opts = {}) {
      this.deadzone = typeof opts.deadzone === 'number' ? opts.deadzone : DEFAULT_DEADZONE;
      this.prevByIndex = {};
    }

    pollAll() {
      const pads = getConnectedGamepads();
      const out = [];
      const activeIds = new Set();

      for (const gp of pads) {
        const cur = readGamepadState(gp, this.deadzone);
        if (!cur) continue;
        activeIds.add(cur.index);
        const prev = this.prevByIndex[cur.index] || {};
        const justPressed = {};
        const justReleased = {};
        const keys = [
          'up', 'down', 'left', 'right',
          'dUp', 'dDown', 'dLeft', 'dRight',
          'a', 'b', 'x', 'y',
          'lb', 'rb', 'ltPressed', 'rtPressed',
          'back', 'start', 'confirm', 'cancel',
        ];
        for (const k of keys) {
          justPressed[k] = Boolean(cur[k] && !prev[k]);
          justReleased[k] = Boolean(!cur[k] && prev[k]);
        }
        cur.justPressed = justPressed;
        cur.justReleased = justReleased;
        this.prevByIndex[cur.index] = { ...cur };
        out.push(cur);
      }

      for (const idx of Object.keys(this.prevByIndex)) {
        if (!activeIds.has(Number(idx))) {
          delete this.prevByIndex[idx];
        }
      }
      return out;
    }

    pollMerged() {
      const all = this.pollAll();
      if (all.length === 0) return null;
      if (all.length === 1) return all[0];

      const merged = {
        index: all[0].index,
        id: `${all.length} Controllers`,
        lx: 0,
        ly: 0,
        rx: 0,
        ry: 0,
        lt: 0,
        rt: 0,
        justPressed: {},
        justReleased: {},
      };
      const boolKeys = [
        'up', 'down', 'left', 'right',
        'dUp', 'dDown', 'dLeft', 'dRight',
        'a', 'b', 'x', 'y',
        'lb', 'rb', 'ltPressed', 'rtPressed',
        'back', 'start', 'confirm', 'cancel',
      ];
      for (const k of boolKeys) {
        merged[k] = false;
        merged.justPressed[k] = false;
        merged.justReleased[k] = false;
      }
      for (const p of all) {
        if (Math.abs(p.lx) > Math.abs(merged.lx)) merged.lx = p.lx;
        if (Math.abs(p.ly) > Math.abs(merged.ly)) merged.ly = p.ly;
        if (Math.abs(p.rx) > Math.abs(merged.rx)) merged.rx = p.rx;
        if (Math.abs(p.ry) > Math.abs(merged.ry)) merged.ry = p.ry;
        if (p.lt > merged.lt) merged.lt = p.lt;
        if (p.rt > merged.rt) merged.rt = p.rt;
        for (const k of boolKeys) {
          if (p[k]) merged[k] = true;
          if (p.justPressed[k]) merged.justPressed[k] = true;
          if (p.justReleased[k]) merged.justReleased[k] = true;
        }
      }
      return merged;
    }
  }

  function rumble(padIndex = 0, durationMs = 70, weak = 0.35, strong = 0.55) {
    const pads = getConnectedGamepads();
    const gp = pads[padIndex] || pads[0];
    if (!gp || !gp.vibrationActuator || !gp.vibrationActuator.playEffect) return;
    try {
      gp.vibrationActuator.playEffect('dual-rumble', {
        startDelay: 0,
        duration: durationMs,
        weakMagnitude: Math.max(0, Math.min(1, weak)),
        strongMagnitude: Math.max(0, Math.min(1, strong)),
      });
    } catch (e) {}
  }

  function vibrate(pattern = 14) {
    if (typeof navigator !== 'undefined' && navigator.vibrate) {
      try { navigator.vibrate(pattern); } catch (e) {}
    }
  }

  /**
   * createMenuNavigator — Plug-and-play Gamepad focus navigation for Hub & Room UI.
   * Works across ALL connected controllers simultaneously.
   */
  function createMenuNavigator(opts = {}) {
    const getItems = opts.getItems || (() => []);
    const onConfirm = opts.onConfirm || ((el) => { if (el) el.click(); });
    const onBack = opts.onBack || null;
    const onFocusChange = opts.onFocusChange || null;
    const onPadsChange = opts.onPadsChange || null;
    const isBlocked = opts.isBlocked || (() => false);
    const repeatMs = opts.repeatMs || 210;

    const tracker = new GamepadTracker();
    let rafId = null;
    let lastMoveTs = 0;
    let focusIdx = 0;
    let lastPadCount = -1;
    let destroyed = false;

    function visibleItems() {
      return (getItems() || []).filter((el) => {
        if (!el || el.disabled) return false;
        if (el.offsetParent === null) return false;
        const style = global.getComputedStyle ? global.getComputedStyle(el) : null;
        if (style && (style.visibility === 'hidden' || style.display === 'none')) return false;
        return true;
      });
    }

    function applyFocus(items, idx) {
      if (!items.length) return;
      focusIdx = ((idx % items.length) + items.length) % items.length;
      items.forEach((el, i) => {
        el.dataset.gpFocused = i === focusIdx ? 'true' : 'false';
      });
      const target = items[focusIdx];
      if (target) {
        try { target.focus({ preventScroll: false }); } catch (e) {}
        if (target.scrollIntoView) {
          try { target.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' }); } catch (e) {}
        }
      }
      if (onFocusChange) onFocusChange(target, focusIdx, items);
    }

    function tick(ts) {
      if (destroyed) return;
      const pads = tracker.pollAll();
      if (onPadsChange && pads.length !== lastPadCount) {
        lastPadCount = pads.length;
        onPadsChange(pads);
      }

      if (pads.length > 0 && !isBlocked()) {
        const items = visibleItems();
        if (items.length > 0) {
          // Sync focusIdx if user clicked/focused another element manually
          const activeIdx = items.indexOf(document.activeElement);
          if (activeIdx >= 0) focusIdx = activeIdx;

          // Aggregate inputs from all connected pads
          let dir = 0;
          let confirm = false;
          let back = false;
          for (const p of pads) {
            if (p.right || p.down) dir = 1;
            else if (p.left || p.up) dir = -1;
            if (p.justPressed.a || p.justPressed.start) confirm = true;
            if (p.justPressed.b) back = true;
          }

          if (dir !== 0 && ts - lastMoveTs >= repeatMs) {
            applyFocus(items, focusIdx + dir);
            lastMoveTs = ts;
          }
          if (confirm) {
            const target = items[focusIdx] || items[0];
            if (target) {
              rumble(0, 40, 0.2, 0.2);
              onConfirm(target, focusIdx);
            }
          } else if (back && onBack) {
            onBack();
          }
        }
      }

      rafId = requestAnimationFrame(tick);
    }

    const onPadEvent = () => {
      if (onPadsChange) {
        const pads = getConnectedGamepads();
        lastPadCount = pads.length;
        onPadsChange(pads);
      }
    };
    global.addEventListener('gamepadconnected', onPadEvent);
    global.addEventListener('gamepaddisconnected', onPadEvent);
    onPadEvent();
    rafId = requestAnimationFrame(tick);

    return {
      setFocusIndex(i) {
        const items = visibleItems();
        applyFocus(items, i);
      },
      destroy() {
        destroyed = true;
        if (rafId) cancelAnimationFrame(rafId);
        global.removeEventListener('gamepadconnected', onPadEvent);
        global.removeEventListener('gamepaddisconnected', onPadEvent);
      },
    };
  }

  global.CouchInput = {
    DEFAULT_DEADZONE,
    getConnectedGamepads,
    readGamepadState,
    GamepadTracker,
    createMenuNavigator,
    rumble,
    vibrate,
  };
})(window);
