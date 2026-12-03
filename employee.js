
import { initializeApp } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js";

import {
    getAuth,
    onAuthStateChanged,
    signOut
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";

const firebaseConfig = {
    apiKey: "AIzaSyDUESL1e9ckwOf0CGWNndOE5DDmyFKu_3I",
    authDomain: "projectsj-fa663.firebaseapp.com",
    projectId: "projectsj-fa663",
    storageBucket: "projectsj-fa663.firebasestorage.app",
    messagingSenderId: "586996179896",
    appId: "1:586996179896:web:90a3d49b56765c44ae654d"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);

const logoutButton = document.getElementById("logoutButton");

let isLoggingOut = false;


// Check login session

onAuthStateChanged(auth, async (user) => {

    if (isLoggingOut) {
        return;
    }

    const verifiedUID = sessionStorage.getItem("verifiedUID");

    if (!user || verifiedUID !== user.uid) {

        sessionStorage.removeItem("verifiedUID");

        await signOut(auth).catch(console.error);

        window.location.replace("login.html");

        return;
    }

    document.body.style.visibility = "visible";

    if (logoutButton) {
        logoutButton.disabled = false;
    }

});


// Logout

if (logoutButton) {

    logoutButton.addEventListener("click", async () => {

        isLoggingOut = true;

        logoutButton.disabled = true;

        sessionStorage.removeItem("verifiedUID");

        try {

            await signOut(auth);

            window.location.replace("index.html");

        } catch (error) {

            console.error("Logout error:", error);

            isLoggingOut = false;
            logoutButton.disabled = false;

            alert("Utloggningen misslyckades.");

        }

    });

}
