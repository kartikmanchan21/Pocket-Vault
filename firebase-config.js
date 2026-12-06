import { initializeApp } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-app.js";
import {
  getAuth,
  setPersistence,
  browserLocalPersistence
} from "https://www.gstatic.com/firebasejs/11.0.2/firebase-auth.js";
import {
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager
} from "https://www.gstatic.com/firebasejs/11.0.2/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyBBFuF7uSlC6_A8YnS_1Os86CJAIMvdK4s",
  authDomain: "pocketvault-5511.firebaseapp.com",
  projectId: "pocketvault-5511",
  storageBucket: "pocketvault-5511.firebasestorage.app",
  messagingSenderId: "163221050339",
  appId: "1:163221050339:web:f12b574e46ee08a0f906d6"
};

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);

setPersistence(auth, browserLocalPersistence);

export const db = initializeFirestore(app, {
  localCache: persistentLocalCache({
    tabManager: persistentMultipleTabManager()
  })
});
