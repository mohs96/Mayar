const { initializeApp, applicationDefault } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');

async function list() {
  try {
    const app = initializeApp({
      credential: applicationDefault(),
      projectId: 'math-1bdee'
    });
    const auth = getAuth();
    const result = await auth.listUsers(10);
    console.log(result.users.map(u => ({ uid: u.uid, email: u.email })));
  } catch (e) {
    console.log(e);
  }
}
list();
