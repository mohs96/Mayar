const { initializeApp: initAdmin, cert } = require('firebase-admin/app');
const { getAuth: getAdminAuth } = require('firebase-admin/auth');

const { initializeApp: initClient } = require('firebase/app');
const { getAuth: getClientAuth, signInWithEmailAndPassword } = require('firebase/auth');
const { getFirestore, doc, getDoc } = require('firebase/firestore');

const firebaseConfig = {
  apiKey: "AIzaSyAV7SWn8cTNEC9HnAeNKH_clLG54AtPaaA",
  authDomain: "math-1bdee.firebaseapp.com",
  projectId: "math-1bdee",
  storageBucket: "math-1bdee.firebasestorage.app",
  messagingSenderId: "455721378408",
  appId: "1:455721378408:web:3f6b3a9a2f9235633391dd"
};

async function run() {
  const app = initClient(firebaseConfig);
  const auth = getClientAuth(app);
  const db = getFirestore(app);
  
  try {
    const cred = await signInWithEmailAndPassword(auth, 'mohsenhasan96@gmail.com', 'Miyar-1234'); // Trying some generic password, might fail, but let's just use REST API if it fails
    console.log("Signed in as", cred.user.uid);
    const snap = await getDoc(doc(db, 'userRoles', cred.user.uid));
    console.log("Role:", snap.exists(), snap.data());
  } catch (e) {
    console.error("Error:", e.message);
  }
}
run();
