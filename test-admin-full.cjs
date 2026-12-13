const { initializeApp, applicationDefault } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');
const { getAuth } = require('firebase-admin/auth');

async function test() {
  try {
    const app = initializeApp({
      credential: applicationDefault(),
      projectId: 'math-1bdee'
    });
    
    const db = getFirestore();
    const auth = getAuth();
    
    let authPass = false;
    try {
      await auth.getUser('test-auth-id-123');
    } catch (e) {
      if (e.code === 'auth/user-not-found') {
        authPass = true;
      } else {
        console.log("Auth Error:", e.message);
      }
    }

    let writePass = false;
    try {
      const ref = db.collection('system_diagnostics').doc('write_test');
      await ref.set({ time: new Date().toISOString() });
      await ref.delete();
      writePass = true;
    } catch (e) {
      console.log("Write Error:", e.message);
    }

    console.log(JSON.stringify({ authPass, writePass }));
  } catch (e) {
    console.error(e);
  }
}
test();
