const { initializeApp: initAdmin } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');

async function run() {
  initAdmin({ projectId: 'math-1bdee' });
  const db = getFirestore('G-ZB2JDSX12Q'); // the database ID
  try {
     const snap = await db.collection('userRoles').limit(1).get();
     console.log("SUCCESS, found docs:", snap.size);
  } catch(e) {
     console.error("Error:", e.message);
  }
}
run();
