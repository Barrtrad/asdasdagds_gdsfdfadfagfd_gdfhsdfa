import { initializeApp } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js";

import {
    getAuth,
    signInWithEmailAndPassword,
    signOut,
    setPersistence,
    browserSessionPersistence
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";


// FIREBASE CONFIGURATION

const firebaseConfig = {
    apiKey: "AIzaSyDUESL1e9ckwOf0CGWNndOE5DDmyFKu_3I",
    authDomain: "projectsj-fa663.firebaseapp.com",
    projectId: "projectsj-fa663",
    storageBucket: "projectsj-fa663.firebasestorage.app",
    messagingSenderId: "586996179896",
    appId: "1:586996179896:web:90a3d49b56765c44ae654d"
};

const API_URL = "https://script.google.com/macros/s/AKfycbxpO-JNiCblMe7N16cPYhnOG_cWm1hS4_hYcMFKQiLtakfGxfPXP_OJ2oTJRoX4yw31qQ/exec";

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);


// HTML ELEMENTS

const username = document.getElementById("username");
const password = document.getElementById("password");
const serviceCode = document.getElementById("serviceCode");
const showPassword = document.getElementById("showPassword");
const loginButton = document.getElementById("loginButton");


// SESSION MANAGEMENT

function clearSession() {

    sessionStorage.removeItem("verifiedUID");
    sessionStorage.removeItem("railwaySession");
    sessionStorage.removeItem("employeeRole");

}


// SHOW PASSWORD

if (password && showPassword) {

    showPassword.addEventListener("change", function () {

        password.type = this.checked
            ? "text"
            : "password";

    });

}


// VERIFY EMPLOYEE

async function verifyEmployee(user, enteredServiceCode) {

    const idToken = await user.getIdToken(true);

    const response = await fetch(API_URL, {

        method: "POST",

        headers: {
            "Content-Type": "text/plain;charset=utf-8"
        },

        body: JSON.stringify({

            action: "Login",

            idToken: idToken,

            serviceCode: enteredServiceCode

        })

    });

    if (!response.ok) {

        throw new Error(
            "Serverfel: HTTP " + response.status
        );

    }

    const responseText = await response.text();

    let result;

    try {

        result = JSON.parse(responseText);

    } catch {

        throw new Error(
            "Apps Script returnerade ett ogiltigt svar."
        );

    }

    console.log("API-svar:", {

        success: result.success,

        role: result.role,

        hasSession: !!result.sessionID,

        message: result.message

    });

    if (result.success !== true) {

        throw new Error(
            result.message ||
            "Felaktig tjänstekod eller obehörigt konto."
        );

    }

    if (
        typeof result.sessionID !== "string" ||
        !result.sessionID
    ) {

        throw new Error(
            "Serversession saknas. Kontrollera att Apps Script har publicerats som en ny version."
        );

    }

    if (
        !["Employee", "Dispatcher", "Admin"]
            .includes(result.role)
    ) {

        throw new Error(
            "Servern returnerade en ogiltig behörighet."
        );

    }

    return result;

}


// LOGIN

let isLoggingIn = false;

async function login(event) {

    event.preventDefault();

    if (isLoggingIn) {
        return;
    }

    const enteredUsername =
        username.value.trim().toLowerCase();

    const enteredPassword =
        password.value;

    const enteredServiceCode =
        serviceCode.value.trim();

    if (
        !enteredUsername ||
        !enteredPassword ||
        !enteredServiceCode
    ) {

        alert("Vänligen fyll i alla fält.");

        return;

    }

    const email =
        enteredUsername + "@projectsj.invalid";

    isLoggingIn = true;

    loginButton.disabled = true;
    loginButton.textContent = "Kontrollerar...";

    clearSession();

    try {

        // FIREBASE AUTHENTICATION

        await setPersistence(
            auth,
            browserSessionPersistence
        );

        const credential =
            await signInWithEmailAndPassword(
                auth,
                email,
                enteredPassword
            );

        const user = credential.user;

        // EMPLOYEE VERIFICATION

        const result = await verifyEmployee(
            user,
            enteredServiceCode
        );

        // SAVE SESSION

        sessionStorage.setItem(
            "verifiedUID",
            user.uid
        );

        sessionStorage.setItem(
            "railwaySession",
            result.sessionID
        );

        sessionStorage.setItem(
            "employeeRole",
            result.role
        );

        // SUCCESSFUL LOGIN

        console.log("Inloggning lyckades.");
        console.log("Behörighet:", result.role);

        loginButton.textContent = "Loggar in...";

        window.location.replace("Employee.html");

    } catch (error) {

        clearSession();

        await signOut(auth).catch(console.error);

        console.error("Login error:", error);

        let message = error.message;

        switch (error.code) {

            case "auth/invalid-credential":
            case "auth/wrong-password":
            case "auth/user-not-found":

                message =
                    "Felaktigt användarnamn eller lösenord.";

                break;

            case "auth/user-disabled":

                message =
                    "Ditt personalkonto är inaktiverat.";

                break;

            case "auth/too-many-requests":

                message =
                    "För många inloggningsförsök. Försök igen senare.";

                break;

            case "auth/network-request-failed":

                message =
                    "Kunde inte ansluta till Firebase.";

                break;

        }

        alert(
            "Inloggningen misslyckades:\n\n" +
            message
        );

    } finally {

        isLoggingIn = false;

        loginButton.disabled = false;
        loginButton.textContent = "Logga in";

    }

}


// LOGIN BUTTON

if (loginButton) {

    loginButton.addEventListener("click", login);

}