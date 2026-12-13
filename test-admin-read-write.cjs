const { initializeApp, applicationDefault } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');

async function test() {
  try {
    const app = initializeApp({
      credential: applicationDefault(),
      projectId: 'math-1bdee'
    });
    
    console.log("App projectId:", app.options.projectId);

    const db = getFirestore();
    console.log("Firestore projectId:", db.projectId);
    
    try {
      const snapshot = await db.collection('questionBank').limit(1).get();
      console.log("Firestore Read: PASS (Found " + snapshot.size + " docs)");
    } catch (e) {
      console.log("Firestore Read: FAIL - " + e.message);
    }
  } catch (e) {
    console.error("Fatal:", e);
  }
}

test();
