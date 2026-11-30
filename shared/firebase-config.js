/**
 * Couch Arcade — Firebase Cloud Sync (shared/firebase-config.js)
 * Connects Couch Arcade Leaderboards & Cross-Device Accounts to Firebase Firestore
 * while preserving instant localStorage + P2P offline fallback.
 */
import { initializeApp } from 'https://www.gstatic.com/firebasejs/11.0.1/firebase-app.js';
import {
  getFirestore,
  collection,
  doc,
  setDoc,
  getDoc,
  getDocs,
  query,
  where,
  limit,
} from 'https://www.gstatic.com/firebasejs/11.0.1/firebase-firestore.js';

const firebaseConfig = {
  apiKey: 'AIzaSyCxlTjiwCBPnRNH6vmXPXYYxrj7ohmVyRk',
  authDomain: 'couch-game-hub.firebaseapp.com',
  projectId: 'couch-game-hub',
  storageBucket: 'couch-game-hub.firebasestorage.app',
  messagingSenderId: '521465899998',
  appId: '1:521465899998:web:64ad6039f516c346dbcb4f',
  measurementId: 'G-SYJSV73SYS',
};

function normalizeHandle(username) {
  return String(username || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function safeDocKey(handle) {
  return encodeURIComponent(normalizeHandle(handle)).replace(/\./g, '%2E').slice(0, 64);
}

try {
  const app = initializeApp(firebaseConfig);
  const db = getFirestore(app);

  // ---- 1. Global Per-Game Leaderboards Adapter ----
  if (window.CouchLeaderboard && typeof window.CouchLeaderboard.setCloudAdapter === 'function') {
    window.CouchLeaderboard.setCloudAdapter({
      async submitScore(entry) {
        if (!entry || !entry.id || !entry.gameId) return;
        await setDoc(doc(db, 'leaderboards', String(entry.id)), {
          id: String(entry.id),
          gameId: String(entry.gameId),
          playerName: String(entry.playerName || 'Player').slice(0, 18),
          avatar: String(entry.avatar || '🎮').slice(0, 4),
          accountHandle: String(entry.accountHandle || '').slice(0, 24),
          value: Number(entry.value),
          secondary: entry.secondary !== undefined ? Number(entry.secondary) : null,
          detail: String(entry.detail || '').slice(0, 48),
          mode: String(entry.mode || 'Standard').slice(0, 20),
          ts: Number(entry.ts) || Date.now(),
        });
      },
      async fetchScores(gameId, maxCount = 50) {
        const q = query(
          collection(db, 'leaderboards'),
          where('gameId', '==', String(gameId)),
          limit(maxCount)
        );
        const snap = await getDocs(q);
        const out = [];
        snap.forEach((d) => {
          const data = d.data();
          if (data && data.id) {
            if (data.secondary === null) delete data.secondary;
            out.push(data);
          }
        });
        return out;
      },
    });

    // Background-refresh all registered games so Main Menu / Room cards display live global records
    const allGames = (window.CouchGames && window.CouchGames.getAll) ? window.CouchGames.getAll() : [];
    for (const g of allGames) {
      window.CouchLeaderboard.refreshFromCloud(g.id).catch(() => {});
    }
  }

  // ---- 2. Cross-Device Accounts & Trophies Adapter ----
  if (window.CouchAccounts && typeof window.CouchAccounts.setCloudAdapter === 'function') {
    window.CouchAccounts.setCloudAdapter({
      async saveAccount(acc) {
        if (!acc || !acc.handle) return;
        const key = safeDocKey(acc.handle);
        if (!key) return;
        await setDoc(doc(db, 'accounts', key), {
          username: String(acc.username || '').slice(0, 18),
          handle: acc.handle,
          pinHash: String(acc.pinHash || ''),
          hasPin: Boolean(acc.hasPin || acc.pinHash),
          avatar: String(acc.avatar || '🛸').slice(0, 4),
          achievements: acc.achievements || {},
          veteran: acc.veteran || {},
          stats: acc.stats || { gamesPlayed: {} },
          createdAt: Number(acc.createdAt) || Date.now(),
          lastLoginAt: Date.now(),
        }, { merge: true });
      },
      async lookupAccount(username, pinHash) {
        const handle = normalizeHandle(username);
        if (!handle) return { ok: false, notFound: true };
        const key = safeDocKey(handle);
        const snap = await getDoc(doc(db, 'accounts', key));
        if (!snap.exists()) {
          return { ok: false, notFound: true, error: `No account named "${String(username).trim()}" found.` };
        }
        const data = snap.data();
        if (data.pinHash && data.pinHash !== String(pinHash || '')) {
          return { ok: false, wrongPin: true, error: 'Incorrect 4-digit PIN — try again!' };
        }
        const safeAcc = { ...data };
        delete safeAcc.pinHash;
        return { ok: true, account: safeAcc };
      },
    });
  }
} catch (err) {
  console.warn('[Couch Arcade] Firebase init warning (falling back to local/P2P mode):', err);
}
