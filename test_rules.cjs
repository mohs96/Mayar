const { initializeApp } = require('firebase/app');
const { getAuth, signInWithEmailAndPassword } = require('firebase/auth');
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
  const app = initializeApp(firebaseConfig);
  const auth = getAuth(app);
  const db = getFirestore(app);
  try {
    const cred = await signInWithEmailAndPassword(auth, 'tester101726413327170@miyar-test.invalid', 'Password123!');
    console.log("Signed in:", cred.user.uid);
    const snap = await getDoc(doc(db, 'userRoles', cred.user.uid));
    console.log("Role doc exists:", snap.exists(), snap.data());
  } catch (e) {
    console.error("Error:", e.message);
  }
}
run();
