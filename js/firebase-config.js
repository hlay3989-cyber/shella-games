// =============================================
// إعدادات Firebase — الكل هنا
// =============================================

import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js';
import { getAuth } from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js';
import { getFirestore } from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js';
import { getDatabase } from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js';

const firebaseConfig = {
  apiKey: "AIzaSyCi5Aol9Tv9GYiKjd03jEcvFFUkgX63kfs",
  authDomain: "shella-games.firebaseapp.com",
  projectId: "shella-games",
  storageBucket: "shella-games.firebasestorage.app",
  messagingSenderId: "644916983622",
  appId: "1:644916983622:web:ced75aed4770b51723d747"
};

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);
export const rtdb = getDatabase(app);
