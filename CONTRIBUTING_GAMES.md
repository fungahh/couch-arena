# Adding a New Game to Couch Arcade

Adding a new game requires **only two steps**—no edits to `index.html`, `room.html`, `shared/room-lobby.js`, `shared/accounts.js`, or `shared/leaderboard.js`!

---

## Step 1: Copy the Starter Template

Copy `games/_template/` to `games/<your-game-id>/` and update `GAME_ID` and `CODE_PREFIX` in `game.js`.

The template already includes:
- **`shared/room-sync.js`** — WebRTC P2P UDP (`fastConns`) + WSS fallback + RTT ping badge + TV/Phone controller modes + WakeLock.
- **`shared/input.js`** — Unified Keyboard, zero-delay Touch (`pointerdown` + `touch-action: none`), and multi-Gamepad API (`CouchInput.GamepadTracker`).
- **`shared/accounts.js`** — Avatars, login profiles, achievements, and Veteran Points.
- **`shared/leaderboard.js`** — Local persistent leaderboards + automatic P2P room syncing + Firebase-ready adapter.

---

## Step 2: Register Your Game in `games-registry.js`

Append a single object to `window.GAME_HUB_REGISTRY` in `games-registry.js`:

```js
{
  id: 'bumper-boats',
  codePrefix: 'BB', // 1 or 2 unique uppercase letters (e.g., BB482)
  title: 'Bumper Boats',
  tagline: 'Splashy Arena Knockout',
  description: 'Bump rivals off the sunny island across 60-second rounds!',
  path: 'games/bumper-boats/index.html',
  launchParams: 'host=1',
  players: '1–5P Room · Arena',
  input: 'Keyboard, Pad, Touch & TV',
  accent: '#0ea5e9',
  ctaBg: '#f97316',
  badge: 'NEW!',
  roomFlair: {
    icon: '🚤',
    eyebrow: 'Sunny Lagoon · Arena Knockout',
    bannerBg: 'linear-gradient(135deg, #38bdf8 0%, #22c55e 100%)',
    bannerText: '#fffdf8',
    accent: '#0ea5e9',
    launchLabel: 'Launch Bumper Boats!',
    controlsTip: 'Steer with WASD / Stick / Phone · Boost with Space / A!',
  },
  // Rendered & synced automatically in room.html and passed as URL query params!
  roomOptions: [
    {
      id: 'rounds',
      type: 'choice',
      label: '🏁 Rounds:',
      default: '3',
      choices: [
        { value: '1', label: '1 Round' },
        { value: '3', label: 'Best of 3' },
        { value: '5', label: 'Best of 5' },
      ],
    },
  ],
  // Powers the Leaderboard modal automatically!
  leaderboard: {
    metric: 'score',
    label: 'High Score',
    sort: 'desc', // or 'asc' for fastest times
    formatValue: (v) => `${Number(v || 0).toLocaleString()} pts`,
  },
  // Auto-registered into CouchAccounts!
  achievements: [
    { id: 'bb_first_win', icon: '🚤', title: 'Lagoon Captain', desc: 'Win your first Bumper Boats match.' },
  ],
  veteranTitles: ['Deckhand', 'Wave Rider', 'Lagoon Ace', 'Splash Veteran', 'Captain', 'Admiral', 'Sea Legend'],
  artSvg: `<svg viewBox="0 0 360 195" xmlns="http://www.w3.org/2000/svg"><rect width="360" height="195" fill="#38bdf8"/></svg>`,
}
```

---

## Low-Latency Checklist for New Games
1. Send continuous movement/steering over `room.sendRealtime(...)` (UDP unordered channel).
2. Send discrete one-shot actions (hard drop, jump, confirm, round start) over `room.sendSignal(...)` (reliable P2P channel).
3. If holding digital buttons over UDP, include a held-buttons bitmask so a dropped release packet can never stick a control.
4. Use `pointerdown` + `touch-action: none` on every mobile/phone controller button.
5. Call `window.CouchLeaderboard.submitScore({ gameId, value, detail, mode, room })` at the end of every match.
