import { initializeApp } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js";

import {
    getAuth,
    signInWithEmailAndPassword,
    signOut,
    setPersistence,
    inMemoryPersistence
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";

// Firebase configuration
const firebaseConfig = {
    apiKey: "AIzaSyDUESL1e9ckwOf0CGWNndOE5DDmyFKu_3I",
    authDomain: "projectsj-fa663.firebaseapp.com",
    projectId: "projectsj-fa663",
    storageBucket: "projectsj-fa663.firebasestorage.app",
    messagingSenderId: "586996179896",
    appId: "1:586996179896:web:90a3d49b56765c44ae654d"
};

// Google Apps Script
const API_URL = "https://script.google.com/macros/s/AKfycbx3jrtf-8eHD2EETf9j1-5fXMLgB9tDOhiec-dMe7jlExKKDPTpK7e2T3AtjQmxuI50IA/exec";

// Initialize Firebase
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);

// HTML elements
const username = document.getElementById("username");
const password = document.getElementById("password");
const serviceCode = document.getElementById("serviceCode");
const showPassword = document.getElementById("showPassword");
const loginButton = document.getElementById("loginButton");

// Show password
if (password && showPassword) {
    showPassword.addEventListener("change", function() {
        password.type = this.checked ? "text" : "password";
    });
}

// Login function
async function login(event) {

    event.preventDefault();

    const enteredUsername = username.value.trim().toLowerCase();
    const enteredPassword = password.value;
    const enteredServiceCode = serviceCode.value.trim();

    // Check empty fields
    if (!enteredUsername || !enteredPassword || !enteredServiceCode) {
        alert("Vänligen fyll i alla fält.");
        return;
    }

    const email = enteredUsername + "@projectsj.invalid";

    loginButton.disabled = true;
    loginButton.textContent = "Kontrollerar...";

    try {

        // Do not persist unverified login
        await setPersistence(auth, inMemoryPersistence);

        // Verify username and password
        const credential = await signInWithEmailAndPassword(
            auth,
            email,
            enteredPassword
        );

        const user = credential.user;

        // Get Firebase ID token
        const idToken = await user.getIdToken();

        // Verify service code and employee status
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

        // Deny unauthorized users
        if (result.success !== true) {

            await signOut(auth);

            alert("Felaktig tjänstekod eller obehörigt konto.");
            return;
        }

        // Successful verification
        alert("Inloggningen lyckades!");

        // Sign out until the employee portal is implemented
        await signOut(auth);

        // Future employee portal
        // window.location.href = "Employee.html";

    } catch (error) {

        await signOut(auth).catch(console.error);

        console.error("Login error:", error);

        alert("Inloggningen misslyckades.");

    } finally {

        loginButton.disabled = false;
        loginButton.textContent = "Logga in";

    }
}

// Connect login button
if (loginButton) {
    loginButton.addEventListener("click", login);
}

console.log("Project SJ Firebase connected!");