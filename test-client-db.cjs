const { initializeApp } = require('firebase/app');
const { getFirestore, getDoc, doc } = require('firebase/firestore');
const { getAuth, signInWithEmailAndPassword, createUserWithEmailAndPassword } = require('firebase/auth');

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
  const db = getFirestore(app, '(default)');
  const auth = getAuth(app);
  
  const email = `test-verify-${Date.now()}@miyar-test.invalid`;
  const password = 'Password123!';
  
  try {
     const cred = await createUserWithEmailAndPassword(auth, email, password);
     console.log("Created user:", cred.user.uid);
     
     const snap = await getDoc(doc(db, 'userRoles', cred.user.uid));
     console.log("SUCCESS, found:", snap.exists());
  } catch(e) {
     if (e.code === 'auth/operation-not-allowed') {
          console.log("Cannot create user, skipping.");
     } else {
        console.error("Error:", e.message);
     }
  } finally {
     process.exit(0);
  }
}
run();
