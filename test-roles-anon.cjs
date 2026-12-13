const { initializeApp } = require('firebase/app');
const { getAuth, signInAnonymously } = require('firebase/auth');
const { getFirestore, doc, getDoc } = require('firebase/firestore');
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
  const app = initializeApp(firebaseConfig);
  const auth = getAuth(app);
  const safeDatabaseId = fallbackConfig.firestoreDatabaseId?.startsWith('G-') ? '(default)' : (fallbackConfig.firestoreDatabaseId || '(default)');
  const db = getFirestore(app, safeDatabaseId);
  
  try {
    const cred = await signInAnonymously(auth);
    console.log("Signed in anonymously as", cred.user.uid);
    
    const snap = await getDoc(doc(db, 'userRoles', cred.user.uid));
    console.log("Read role SUCCESS:", snap.exists());
    
  } catch (e) {
    console.error("Error:", e.message);
  } finally {
      process.exit(0);
  }
}
run();
