import { initializeApp } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js";

import {
    getAuth,
    signInWithEmailAndPassword,
    signOut,
    setPersistence,
    browserSessionPersistence
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";

const firebaseConfig = {
    apiKey: "AIzaSyDUESL1e9ckwOf0CGWNndOE5DDmyFKu_3I",
    authDomain: "projectsj-fa663.firebaseapp.com",
    projectId: "projectsj-fa663",
    storageBucket: "projectsj-fa663.firebasestorage.app",
    messagingSenderId: "586996179896",
    appId: "1:586996179896:web:90a3d49b56765c44ae654d"
};

const API_URL = "https://script.google.com/macros/s/AKfycbx3jrtf-8eHD2EETf9j1-5fXMLgB9tDOhiec-dMe7jlExKKDPTpK7e2T3AtjQmxuI50IA/exec";

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);

const username = document.getElementById("username");
const password = document.getElementById("password");
const serviceCode = document.getElementById("serviceCode");
const showPassword = document.getElementById("showPassword");
const loginButton = document.getElementById("loginButton");

if (password && showPassword) {
    showPassword.addEventListener("change", function() {
        password.type = this.checked ? "text" : "password";
    });
}

async function login(event) {

    event.preventDefault();

    const enteredUsername = username.value.trim().toLowerCase();
    const enteredPassword = password.value;
    const enteredServiceCode = serviceCode.value.trim();

    if (!enteredUsername || !enteredPassword || !enteredServiceCode) {
        alert("Vänligen fyll i alla fält.");
        return;
    }

    const email = enteredUsername + "@projectsj.invalid";

    loginButton.disabled = true;
    loginButton.textContent = "Kontrollerar...";

    sessionStorage.removeItem("verifiedUID");

    try {

        await setPersistence(auth, browserSessionPersistence);

        const credential = await signInWithEmailAndPassword(
            auth,
            email,
            enteredPassword
        );

        const user = credential.user;
        const idToken = await user.getIdToken();

        const response = await fetch(API_URL, {
            method: "POST",
            headers: {
                "Content-Type": "text/plain;charset=utf-8"
            },
            body: JSON.stringify({
                idToken: idToken,
                serviceCode: enteredServiceCode
            })
        });

        if (!response.ok) {
            throw new Error("Server connection failed.");
        }

        const result = await response.json();

        if (result.success !== true) {

            await signOut(auth);

            alert("Felaktig tjänstekod eller obehörigt konto.");
            return;
        }

        // Successful login

        sessionStorage.setItem("verifiedUID", user.uid);

        window.location.replace("Employee.html");

    } catch (error) {

        sessionStorage.removeItem("verifiedUID");

        await signOut(auth).catch(console.error);

        console.error("Login error:", error);

        alert("Inloggningen misslyckades.");

    } finally {

        loginButton.disabled = false;
        loginButton.textContent = "Logga in";

    }
}

if (loginButton) {
    loginButton.addEventListener("click", login);
}