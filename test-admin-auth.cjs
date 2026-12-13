const { initializeApp, applicationDefault } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');

async function test() {
  try {
    const app = initializeApp({
      credential: applicationDefault(),
      projectId: 'math-1bdee'
    });
    const auth = getAuth();
    await auth.getUser('non-existent-user-123');
  } catch (e) {
    console.log(e.message);
  }
}
test();
