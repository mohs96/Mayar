const { initializeApp, applicationDefault } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');

async function test() {
  try {
    const app = initializeApp({
      credential: applicationDefault(),
      projectId: 'math-1bdee'
    });
    const auth = getAuth();
    
    try {
      await auth.verifyIdToken('fake-token-string-that-is-invalid');
    } catch (e) {
      if (e.code === 'auth/argument-error' || e.code === 'auth/invalid-id-token') {
        console.log("VerifyIdToken: PASS (Validated locally/fetched JWKS successfully)");
      } else {
        console.log("VerifyIdToken Error:", e.code, e.message);
      }
    }
  } catch (e) {
    console.error(e);
  }
}
test();
