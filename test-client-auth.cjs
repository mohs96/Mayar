const { initializeApp: initAdmin, cert } = require('firebase-admin/app');
const { getAuth: getAdminAuth } = require('firebase-admin/auth');

const { initializeApp: initClient } = require('firebase/app');
const { getAuth: getClientAuth, signInWithCustomToken } = require('firebase/auth');
const { getFirestore, doc, getDoc } = require('firebase/firestore');

const firebaseConfig = {
  apiKey: process.env.VITE_FIREBASE_API_KEY,
  authDomain: process.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: process.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.VITE_FIREBASE_APP_ID
};

async function run() {
  initAdmin({ projectId: 'math-1bdee' });
  const customToken = await getAdminAuth().createCustomToken('test-uid-12345');
  
  const app = initClient(firebaseConfig);
  const auth = getClientAuth(app);
  const db = getFirestore(app, '(default)');
  
  try {
    const cred = await signInWithCustomToken(auth, customToken);
    console.log("Signed in as", cred.user.uid);
    
    const roleRef = doc(db, 'userRoles', cred.user.uid);
    const roleSnap = await getDoc(roleRef);
    console.log("Role exists?", roleSnap.exists());
    
    const studentRef = doc(db, 'students', cred.user.uid);
    const studentSnap = await getDoc(studentRef);
    console.log("Student exists?", studentSnap.exists());
    
    console.log("SUCCESS");
  } catch (e) {
    console.error("ERROR:", e.message);
  }
}
run();
