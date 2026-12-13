const { initializeApp, applicationDefault } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');

async function getRoles() {
  const app = initializeApp({ credential: applicationDefault(), projectId: 'math-1bdee' });
  const db = getFirestore();
  const rolesSnap = await db.collection('userRoles').get();
  console.log(rolesSnap.docs.map(d => ({ id: d.id, data: d.data() })));
}
getRoles();
