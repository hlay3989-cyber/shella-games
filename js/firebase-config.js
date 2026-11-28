export const firebaseConfig = {
  apiKey: "AIzaSyCi5Aol9Tv9GYiKjd03jEcvFFUkgX63kfs",
  authDomain: "shella-games.firebaseapp.com",
  databaseURL: "https://shella-games-default-rtdb.europe-west1.firebasedatabase.app",
  projectId: "shella-games",
  storageBucket: "shella-games.firebasestorage.app",
  messagingSenderId: "644916983622",
  appId: "1:644916983622:web:ced75aed4770b51723d747"
};

let app, auth, db, rtdb;
let initPromise = null;

export async function initFirebase() {
  if (initPromise) return initPromise;
  
  initPromise = (async () => {
    const { initializeApp } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js');
    const { getAuth } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js');
    const { getFirestore } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js');
    const { getDatabase } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js');

    app = initializeApp(firebaseConfig);
    auth = getAuth(app);
    db = getFirestore(app);
    rtdb = getDatabase(app);
    return { app, auth, db, rtdb };
  })();
  
  return initPromise;
}
