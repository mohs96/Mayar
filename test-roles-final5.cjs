const { initializeApp: initClient } = require('firebase/app');
const { getAuth: getClientAuth, signInWithCustomToken } = require('firebase/auth');
const { getFirestore: getClientFirestore, doc, getDoc } = require('firebase/firestore');

const { initializeApp: initAdmin, cert } = require('firebase-admin/app');
const { getAuth: getAdminAuth } = require('firebase-admin/auth');

const fallbackConfig = require('./firebase-applet-config.json');

const firebaseConfig = {
  apiKey: fallbackConfig.apiKey,
  authDomain: fallbackConfig.authDomain,
  projectId: fallbackConfig.projectId,
  storageBucket: fallbackConfig.storageBucket,
  messagingSenderId: fallbackConfig.messagingSenderId,
  appId: fallbackConfig.appId
};

async function run() {
  initAdmin({ projectId: fallbackConfig.projectId });
  
  const app = initClient(firebaseConfig);
  const auth = getClientAuth(app);
  
  const safeDatabaseId = fallbackConfig.firestoreDatabaseId?.startsWith('G-') ? '(default)' : (fallbackConfig.firestoreDatabaseId || '(default)');
  const db = getClientFirestore(app, safeDatabaseId);
  
  try {
    console.log("Generating custom token...");
    const customToken = await getAdminAuth().createCustomToken('qCRW1uKP1IdRXYpNO7uiLf3SRT01');
    
    console.log("Signing in with custom token...");
    const cred = await signInWithCustomToken(auth, customToken);
    console.log("Signed in as", cred.user.uid);
    
    console.log("Fetching userRoles...");
    try {
      const snap = await getDoc(doc(db, 'userRoles', cred.user.uid));
      console.log("Read role SUCCESS:", snap.exists(), snap.data());
    } catch (e) {
      console.log("Read role FAILED:", e.message);
    }
  } catch (e) {
    console.error("Fatal Error:", e.message);
  } finally {
    process.exit(0);
  }
}
run();
