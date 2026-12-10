// Conexão com o Firebase pelo CDN. Os outros arquivos importam tudo daqui,
// então trocar a versão do SDK é só mudar a constante abaixo.
import { initializeApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import {
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";
import {
  getDatabase,
  onValue,
  push,
  ref,
  runTransaction,
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-database.js";

// a apiKey do Firebase identifica o app, não é senha: quem protege os dados são as regras do banco
const firebaseConfig = {
  apiKey: "AIzaSyDnmw3v0eCLQjn6D_J5VQtRu7vGF4OIUb0",
  authDomain: "petrobras-firjan-senai.firebaseapp.com",
  databaseURL: "https://petrobras-firjan-senai-default-rtdb.firebaseio.com",
  projectId: "petrobras-firjan-senai",
  storageBucket: "petrobras-firjan-senai.firebasestorage.app",
  messagingSenderId: "66402462768",
  appId: "1:66402462768:web:1f891edabf0f18526251f5",
};

const app = initializeApp(firebaseConfig);

export const auth = getAuth(app);
export const db = getDatabase(app);
export { onAuthStateChanged, onValue, push, ref, runTransaction, signInWithEmailAndPassword, signOut };
