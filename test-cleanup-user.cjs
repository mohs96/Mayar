const { initializeApp, applicationDefault } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');

async function clean() {
  try {
    const app = initializeApp({
      credential: applicationDefault(),
      projectId: 'math-1bdee'
    });
    const auth = getAuth();
    await auth.deleteUser('exlE2WvxiYgMXMnBlFJCgBCbkOk2');
    console.log("Cleanup successful");
  } catch (e) {
    console.log(e);
  }
}
clean();
