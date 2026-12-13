const { initializeApp, applicationDefault } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');

async function test() {
  try {
    const app = initializeApp({
      credential: applicationDefault(),
      projectId: 'math-1bdee'
    });
    const auth = getAuth();
    const token = await auth.createCustomToken('test-student-id');
    console.log(token);
  } catch (e) {
    console.error(e.message);
  }
}
test();
