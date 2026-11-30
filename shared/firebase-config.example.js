/**
 * Couch Arcade — Optional Firebase Cloud Adapter (shared/firebase-config.example.js)
 *
 * HOW TO ENABLE CLOUD LEADERBOARDS LATER:
 * 1. Create a free Firebase project at https://console.firebase.google.com
 * 2. Enable Firestore Database and paste firestore.rules from the repo root.
 * 3. Copy this file to `shared/firebase-config.js` and fill in your firebaseConfig below.
 * 4. Add `<script type="module" src="shared/firebase-config.js"></script>` after `shared/leaderboard.js`.
 *
 * Until then, Couch Arcade runs 100% client-only with localStorage + live P2P Room Leaderboard sync!
 */

// Example config (replace with values from Firebase Console -> Project Settings -> Web App):
const firebaseConfig = {
  apiKey: 'YOUR_API_KEY',
  authDomain: 'YOUR_PROJECT.firebaseapp.com',
  projectId: 'YOUR_PROJECT_ID',
  storageBucket: 'YOUR_PROJECT.appspot.com',
  messagingSenderId: 'YOUR_SENDER_ID',
  appId: 'YOUR_APP_ID',
};

// Optional: Register a Google Cast Custom Web Receiver App ID at https://cast.google.com/publish
// Point its receiver URL to `https://<your-site>/tv-receiver.html` and set:
// window.COUCH_CAST_APP_ID = 'YOUR_CAST_APP_ID';

async function initFirebaseLeaderboards() {
  if (!firebaseConfig.apiKey || firebaseConfig.apiKey === 'YOUR_API_KEY') return;
  if (!window.CouchLeaderboard) return;

  const { initializeApp } = await import('https://www.gstatic.com/firebasejs/11.0.1/firebase-app.js');
  const {
    getFirestore,
    collection,
    doc,
    setDoc,
    getDocs,
    query,
    where,
    limit,
  } = await import('https://www.gstatic.com/firebasejs/11.0.1/firebase-firestore.js');

  const app = initializeApp(firebaseConfig);
  const db = getFirestore(app);

  window.CouchLeaderboard.setCloudAdapter({
    async submitScore(entry) {
      await setDoc(doc(db, 'leaderboards', entry.id), {
        id: entry.id,
        gameId: entry.gameId,
        playerName: entry.playerName,
        avatar: entry.avatar,
        accountHandle: entry.accountHandle || '',
        value: Number(entry.value),
        secondary: entry.secondary ?? null,
        detail: entry.detail || '',
        mode: entry.mode || 'Standard',
        ts: Number(entry.ts) || Date.now(),
      });
    },
    async fetchScores(gameId, maxCount = 50) {
      const q = query(
        collection(db, 'leaderboards'),
        where('gameId', '==', gameId),
        limit(maxCount)
      );
      const snap = await getDocs(q);
      const out = [];
      snap.forEach((d) => out.push(d.data()));
      return out;
    },
  });
}

initFirebaseLeaderboards().catch((err) => {
  console.warn('[Couch Arcade] Firebase adapter skipped:', err);
});
