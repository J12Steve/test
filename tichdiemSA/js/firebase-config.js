import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

export const firebaseConfig = {
  apiKey: "AIzaSyDEFUYT845EKobiU3i73kY-e7hEw2I_Xrg",
    authDomain: "tichdiemtestsa.firebaseapp.com",
    projectId: "tichdiemtestsa",
    storageBucket: "tichdiemtestsa.firebasestorage.app",
    messagingSenderId: "376223876880",
    appId: "1:376223876880:web:82409caaf0cffa4663c795"
};

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);
