const { initializeApp } = require('firebase/app');
const { getFirestore, getDoc, doc } = require('firebase/firestore');

const firebaseConfig = {
  apiKey: "AIzaSyDJ7lZKXAiaAnySXt1hA4tPDrfkLfF-9S8",
  authDomain: "encouraging-library-16pck.firebaseapp.com",
  projectId: "encouraging-library-16pck",
  storageBucket: "encouraging-library-16pck.firebasestorage.app",
  messagingSenderId: "485889290880",
  appId: "1:485889290880:web:e17e0286d789da9e902c65"
};

async function run() {
  const app = initializeApp(firebaseConfig);
  const db = getFirestore(app, '(default)');
  
  try {
     const snap = await getDoc(doc(db, 'testPublic', 'test'));
     console.log("SUCCESS testPublic encouraging-library-16pck, exists:", snap.exists());
  } catch(e) {
     console.error("Error testPublic encouraging-library-16pck:", e.message);
  } finally {
     process.exit(0);
  }
}
run();
