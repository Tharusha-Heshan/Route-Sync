import { initializeApp } from "firebase/app";
import { getAuth } from "firebase/auth";

const firebaseConfig = {
  apiKey: "REMOVED",
  authDomain: "route-sync-69.firebaseapp.com",
  projectId: "route-sync-69",
  storageBucket: "route-sync-69.firebasestorage.app",
  messagingSenderId: "266535576108",
  appId: "1:266535576108:web:52fc2b2bd7e2797fb7a789"
};

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
