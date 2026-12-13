const { initializeApp } = require('firebase/app');
const { getAuth, signInWithEmailAndPassword, createUserWithEmailAndPassword } = require('firebase/auth');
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
  
  const email = `test-proper-${Date.now()}@miyar-test.invalid`;
  const password = 'Password123!';
  
  try {
    console.log("Creating user...");
    const cred = await createUserWithEmailAndPassword(auth, email, password);
    console.log("Created & Signed in as", cred.user.uid);
    
    console.log("Fetching userRoles...");
    try {
      const snap = await getDoc(doc(db, 'userRoles', cred.user.uid));
      console.log("Read role SUCCESS:", snap.exists());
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
