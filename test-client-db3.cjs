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
  const db = getFirestore(app, 'G-ZB2JDSX12Q');
  
  try {
     const snap = await getDoc(doc(db, 'testPublic', 'test'));
     console.log("SUCCESS testPublic G-ZB2JDSX12Q, exists:", snap.exists());
  } catch(e) {
     console.error("Error testPublic G-ZB2JDSX12Q:", e.message);
  } finally {
     process.exit(0);
  }
}
run();
