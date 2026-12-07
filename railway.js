
import { getAuth, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";
import { getDatabase, ref, onValue } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-database.js";
import { renderRailwayMap, zoomRailwayMap, trainInfo } from "./railwayMap.js";

const auth = getAuth();
const db = getDatabase(auth.app, "https://projectsj-fa663-default-rtdb.europe-west1.firebasedatabase.app");
const API_URL = "https://script.google.com/macros/s/AKfycbz35fMsXncRuQwsyt5AF56q3RYgi9k6tCEki9lIvck_-mp6_oiY6yOIIm2aWBp0Voq4aA/exec";

const ROLES = ["Employee", "Dispatcher", "Admin"];
const HEARTBEAT_TIMEOUT = 60;
const RECONNECT_DELAY = 5000;
const REFRESH_INTERVAL = 60000;
const COMMAND_TIMEOUT = 60000;

let role = "", start = "";
let servers = {}, signals = {}, blocks = {}, switches = {};
let selected = null;
let valid = false, loading = false, sessionValid = false;
let connected = false, received = false, lastUpdate = 0;
let generation = 0, authGeneration = 0;
let subscriptions = [], permissionSubscription = null;
let reconnectTimer = null;

const pendingCommands = new Map();
const commandListeners = new Map();

const canView = () => ROLES.includes(role);
const canDispatch = () => ["Dispatcher", "Admin"].includes(role);
const canOperateSwitch = () => canView();

// API

async function api(action, data = {}) {
    const user = auth.currentUser;
    const sessionID = sessionStorage.getItem("railwaySession");

    if (!user || !sessionID)
        throw new Error("Session saknas. Logga in igen.");

    const response = await fetch(API_URL, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({
            ...data, action,
            idToken: await user.getIdToken(),
            sessionID
        }),
        signal: AbortSignal.timeout(30000)
    });

    if (!response.ok)
        throw new Error("HTTP-fel: " + response.status);

    const result = await response.json();

    if (result.success !== true) {
        const error = new Error(
            (result.message || "Anropet misslyckades.") +
            " [" + action +
            (result.version ? " | " + result.version : "") + "]"
        );
        error.apiRejected = true;
        throw error;
    }

    return result;
}

// NAVIGATION OCH GRÄNSSNITT

const nav = document.createElement("button");
nav.type = "button";
nav.className = "nav-item";
nav.setAttribute("onclick", "showPage('stallverk')");
nav.innerHTML = `<i data-lucide="waypoints"></i><span>Ställverk</span>`;
document.querySelector(".sidebar-navigation").append(nav);

const page = document.createElement("div");
page.id = "stallverk";
page.className = "page";

page.innerHTML = `
<div class="railway-panel" id="railwayPanel">
    <header class="railway-header">
        <div class="railway-brand">
            PROJECT SJ <span>TRAFIKLEDNING</span>
        </div>
        <div class="railway-header-right">
            <span id="railwayRole">—</span>
            <span id="railwayConnection">Ej ansluten</span>
        </div>
    </header>

    <div class="railway-toolbar">
        <label>Spelserver
            <select id="railwayServer"></select>
        </label>
        <label>Trafikledningsområde
            <select id="railwaySection"></select>
        </label>
        <div class="railway-spacer"></div>
        <button id="railwayRefresh">Anslut</button>
        <button id="railwayZoomOut">−</button>
        <button id="railwayZoomIn">+</button>
        <button id="railwayOverview">Översikt</button>
        <button id="railwayFullscreen">Helskärm</button>
    </div>

    <div id="railwayMap" class="railway-map"></div>

    <div class="railway-commandbar">
        <div id="railwaySelection">Välj ett objekt i spårplanen</div>
        <div class="railway-spacer"></div>
        <span id="railwayPending"></span>
        <button id="railwayStraight" hidden>Rakläge</button>
        <button id="railwayDiverging" hidden>Sidoläge</button>
        <button id="railwayLocal" hidden>Lokalfrigiv</button>
        <button id="railwayCancel" hidden>Återta tågväg</button>
        <button id="railwayClear" hidden>Avbryt val</button>
    </div>

    <div id="railwayDetails" class="railway-details" hidden></div>

    <div class="railway-legend">
        <span><i class="legend-free"></i> Fritt</span>
        <span><i class="legend-reserved"></i> Låst</span>
        <span><i class="legend-occupied"></i> Belagt</span>
        <span><i class="legend-local"></i> Lokalfrigivet</span>
        <span><b class="legend-manual">M</b> Manuell styrning</span>
        <span><i class="legend-unknown"></i> Okänt / ej valt</span>
    </div>

    <div class="railway-log-header">HÄNDELSELOGG</div>
    <div id="railwayLog" class="railway-log" role="log"></div>
</div>`;

document.querySelector(".main-content").append(page);
window.lucide?.createIcons();

const get = id => document.getElementById("railway" + id);
const server = get("Server");
const section = get("Section");

// HJÄLPFUNKTIONER

function log(message, error = false) {
    const row = document.createElement("div");
    row.className = error ? "railway-log-error" : "";
    row.textContent = new Date().toLocaleTimeString("sv-SE") + "   " + message;
    get("Log").prepend(row);

    while (get("Log").children.length > 50)
        get("Log").lastElementChild.remove();
}

function options(element, values, names = {}) {
    const previous = element.value;
    element.replaceChildren();

    for (const value of values) {
        const option = document.createElement("option");
        option.value = value;
        option.textContent = names[value] || value;
        element.append(option);
    }

    if (values.includes(previous)) element.value = previous;
}

function updateSections() {
    options(section, ["ALL", ...(servers[server.value]?.Sections || [])],
        { ALL: "Hela spårnätet" });
}

function objectKey(type, id, serverID = server.value) {
    return `${serverID}:${type}:${id}`;
}

function isPending(type, id) {
    const key = objectKey(type, id);
    return [...pendingCommands.values()].some(p => p.keys.includes(key));
}

function commandKeys(action, data, serverID) {
    const keys = [];
    const add = (type, id) => keys.push(objectKey(type, id, serverID));

    if (action === "SetRoute") {
        add("signal", data.startSignal);
        add("signal", data.endSignal);
    }

    if (data.signalID) add("signal", data.signalID);
    if (data.blockID) add("block", data.blockID);
    if (data.switchID) add("switch", data.switchID);

    if (data.routeID) {
        add("route", data.routeID);

        for (const [type, objects] of [
            ["signal", signals], ["block", blocks], ["switch", switches]
        ]) {
            for (const [id, object] of Object.entries(objects)) {
                if (object.RouteID === data.routeID) add(type, id);
            }
        }
    }

    return [...new Set(keys)];
}

function clearSelection() {
    selected = null;
    start = "";
    render();
}

const switchLocked = sw => sw?.Locked === true || !!sw?.RouteID;

function switchKnown(sw) {
    return ["Position", "Occupied", "LocalControl", "Locked"]
        .every(key => typeof sw?.[key] === "boolean");
}

function switchFree(sw) {
    return switchKnown(sw) && !sw.Occupied &&
        sw.ActualOccupied !== true && !switchLocked(sw);
}

function selectedData() {
    if (!selected) return null;
    return { signal: signals, switch: switches, block: blocks }
        [selected.type]?.[selected.id] || null;
}

function addDetail(message, className = "") {
    const details = get("Details");
    const row = document.createElement("div");
    row.className = className;
    row.textContent = message;
    details.hidden = false;
    details.append(row);
}

// SIGNALBESKED

const aspectNames = {
    Stop: "Stopp",
    Kor: "Kör",
    Kor80: "Kör 80",
    Kor40: "Kör 40",
    Kor80VantaStopp: "Kör 80, vänta stopp",
    Kor80VantaKor40: "Kör 80, vänta kör 40",
    Kor80VantaKor80: "Kör 80, vänta kör 80",
    Kor40KortVag: "Kör 40, kort väg",
    VantaStopp: "Vänta stopp",
    VantaKor40: "Vänta kör 40",
    VantaKor80: "Vänta kör 80",
    DvargStopp: "Stopp",
    RorelseTillatenFriVag: "Rörelse tillåten, fri väg",
    RorelseTillatenHinder: "Rörelse tillåten, hinder finns",
    RorelseTillatenKontrolleraVaxlar: "Rörelse tillåten, kontrollera växlar",
    Dark: "Släckt"
};

// MANÖVERPANEL

function renderControls() {
    const data = selectedData();
    const pending = selected && isPending(selected.type, selected.id);
    const allowed = valid && !pending;

    get("Role").textContent = role || "—";
    get("Connection").textContent = valid ? "● Ansluten" :
        sessionValid && server.value ? "● Återansluter..." : "● Ej ansluten";

    get("Connection").classList.toggle("online", valid);
    server.disabled = false;
    section.disabled = false;
    get("Refresh").disabled = loading;

    const count = [...pendingCommands.values()]
        .filter(p => p.serverID === server.value).length;

    get("Pending").textContent = count ? `${count} pågående manövrer` : "";

    for (const id of ["Straight", "Diverging", "Local", "Cancel", "Clear"]) {
        get(id).hidden = true;
        get(id).disabled = true;
    }

    get("Details").hidden = true;
    get("Details").replaceChildren();

    let description = !valid ? "Ingen aktuell data – manövrering spärrad" :
        start ? "Startsignal vald – välj målsignal" :
        "Välj ett objekt i spårplanen";

    if (selected && data && valid) {
        get("Clear").hidden = false;
        get("Clear").disabled = false;

        if (selected.type === "switch") {
            description = !switchKnown(data) ? "Växel · Okänd status" :
                "Växel · " + (data.Position ? "Sidoläge" : "Rakläge");

            if (data.Occupied) description += " · Belagd";
            else if (switchLocked(data)) description += " · Låst";
            else if (data.LocalControl) description += " · Lokalfrigiven";

            const move = allowed && canOperateSwitch() &&
                switchFree(data) && data.LocalControl === false;

            for (const [id, position] of [["Straight", false], ["Diverging", true]]) {
                get(id).hidden = false;
                get(id).disabled = !move || data.Position === position;
                get(id).classList.toggle("active-position", data.Position === position);
            }

            get("Local").hidden = !canDispatch() || data.LocalAvailable !== true;
            get("Local").disabled = !allowed || !canDispatch() ||
                !switchFree(data) || data.LocalAvailable !== true;
            get("Local").textContent = data.LocalControl ?
                "Återta central" : "Lokalfrigiv";
        }

        if (selected.type === "signal" && !start) {
            description = "Signal · " +
                (aspectNames[data.Aspect] || data.Aspect || "Okänd");
        }

        if (selected.type === "block") {
            description = "Spårledning · " +
                (data.Occupied === true ? "Belagd" :
                data.Occupied !== false ? "Okänd" :
                data.RouteID ? "Låst" : "Fri");

            for (const train of trainInfo(data)) {
                addDetail("Tåg " + (train.TrainNumber || "Okänt") +
                    (train.Destination ? " → " + train.Destination : ""));
            }
        }

        if (data.RouteID && canDispatch()) {
            get("Cancel").hidden = false;
            get("Cancel").disabled = !allowed || isPending("route", data.RouteID);
        }

        if (pending) description += " · Manöver pågår";

        if (data.Manual === true) {
            description += " · MANUELL";

            addDetail(selected.type === "signal" ?
                "Manuellt signalbesked: " +
                (aspectNames[data.ManualAspect] || data.ManualAspect) :
                "Manuell blockstatus: " +
                (data.ManualOccupied === "Clear" ? "Tvångsfrigjort" : "Tvångsbelagt"),
                "railway-manual-text");

            if (selected.type === "block") {
                addDetail("Faktisk beläggning: " +
                    (data.ActualOccupied === true ? "Belagt" :
                    data.ActualOccupied === false ? "Fritt" : "Okänd"));
            }
        }
    }

    get("Selection").textContent = description;
}

// HÖGERKLICKSMENY

const contextMenu = document.createElement("div");
contextMenu.className = "railway-context-menu";
contextMenu.hidden = true;
get("Panel").append(contextMenu);

function closeContextMenu() {
    contextMenu.hidden = true;
}

function supportedAspects(data) {
    try {
        const aspects = typeof data.SupportedAspects === "string" ?
            JSON.parse(data.SupportedAspects) : data.SupportedAspects;

        return Array.isArray(aspects) ?
            aspects.filter(v => typeof v === "string") : [];
    } catch {
        return [];
    }
}

function openContextMenu(event, type, id) {
    event.preventDefault();
    event.stopPropagation();
    closeContextMenu();

    if (!valid || !canDispatch() ||
        !["signal", "block"].includes(type) || isPending(type, id)) return;

    const data = (type === "signal" ? signals : blocks)[id];
    if (!data || data.ManualAvailable !== true) return;

    const serverID = server.value;
    selected = { type, id };
    start = "";
    render();
    contextMenu.replaceChildren();

    function line(cls, value) {
        const element = document.createElement("div");
        element.className = cls;
        element.textContent = value;
        contextMenu.append(element);
    }

    function item(label, action, payload = {}, active = false,
                  disabled = false, danger = false) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "railway-context-item";
        button.textContent = (active ? "✓  " : "") + label;
        button.disabled = disabled;
        button.classList.toggle("manual-active", active);
        button.classList.toggle("manual-danger", danger);

        button.onclick = () => {
            closeContextMenu();

            if (!valid || !canDispatch() ||
                server.value !== serverID || isPending(type, id)) return;

            const latest = (type === "signal" ? signals : blocks)[id];
            if (!latest || latest.ManualAvailable !== true) return;

            if (action === "SetSignalAspect" &&
                !supportedAspects(latest).includes(payload.aspect)) return;

            if (action === "ClearBlock" && type !== "block") return;

            command(action, {
                ...(type === "signal" ? { signalID: id } : { blockID: id }),
                ...payload
            });
        };

        contextMenu.append(button);
    }

    line("railway-context-title", type === "signal" ?
        "SIGNALMANÖVRERING" : "BLOCKMANÖVRERING");

    line("railway-context-status", data.Manual ?
        "● Manuell styrning" : "Automatisk styrning");

    line("railway-context-divider", "");

    if (type === "signal") {
        for (const aspect of supportedAspects(data)) {
            item(aspectNames[aspect] || aspect, "SetSignalAspect",
                { aspect }, data.ManualAspect === aspect);
        }

        line("railway-context-divider", "");
        item("Återställ signalautomatik", "ResetSignalAspect", {}, false, !data.Manual);
    } else {
        item("Tvångsbelägg", "SetBlockOccupied",
            { occupied: true }, data.ManualOccupied === "Occupied");

        item("Tvångsfrigör", "SetBlockOccupied",
            { occupied: false }, data.ManualOccupied === "Clear",
            false, data.ActualOccupied === true);

        line("railway-context-divider", "");
        item("Rensa tågnummer", "ClearBlock", {}, false, false, true);
        item("Återställ blockautomatik", "ResetBlockOccupied", {}, false, !data.Manual);

        if (data.ActualOccupied === true)
            line("railway-context-warning", "Tåg befinner sig i blocket.");
    }

    contextMenu.hidden = false;

    const panel = get("Panel");
    const rect = panel.getBoundingClientRect();

    contextMenu.style.left = Math.max(0, Math.min(
        event.clientX - rect.left,
        panel.clientWidth - contextMenu.offsetWidth - 8
    )) + "px";

    contextMenu.style.top = Math.max(0, Math.min(
        event.clientY - rect.top,
        panel.clientHeight - contextMenu.offsetHeight - 8
    )) + "px";
}

document.addEventListener("pointerdown", event => {
    if (!contextMenu.contains(event.target)) closeContextMenu();
});

document.addEventListener("keydown", event => {
    if (event.key === "Escape") closeContextMenu();
});

document.addEventListener("fullscreenchange", closeContextMenu);
window.addEventListener("resize", closeContextMenu);
get("Map").addEventListener("scroll", closeContextMenu);

// SPÅRPLAN

function render() {
    if (!valid || !canDispatch()) closeContextMenu();

    renderRailwayMap(get("Map"), {
        section: "ALL",
        serverID: server.value,
        signals, blocks, switches,
        selected, start, valid,
        callbacks: {
            signal: selectSignal,
            switch: id => selectObject("switch", id),
            block: id => selectObject("block", id),
            signalContext: (event, id) => openContextMenu(event, "signal", id),
            blockContext: (event, id) => openContextMenu(event, "block", id)
        }
    });

    renderControls();
}

function selectObject(type, id) {
    if (!valid) return;
    selected = { type, id };
    start = "";
    render();
}

function selectSignal(id) {
    if (!valid || !signals[id]) return;

    selected = { type: "signal", id };

    if (!canDispatch() || isPending("signal", id)) {
        start = "";
        return render();
    }

    if (signals[id].RouteID && !start) return render();

    if (!start) {
        start = id;
        return render();
    }

    if (start === id) return clearSelection();

    const from = start;
    start = "";

    command("SetRoute", { startSignal: from, endSignal: id });
    render();
}

// REALTIDSANSLUTNING

function unsubscribe(clearData = true) {
    closeContextMenu();
    generation++;

    for (const stop of subscriptions) stop();
    subscriptions = [];

    valid = connected = received = false;
    lastUpdate = 0;

    clearTimeout(reconnectTimer);
    reconnectTimer = null;

    if (clearData) {
        signals = {};
        blocks = {};
        switches = {};
    }
}

function updateValidity() {
    const age = Date.now() / 1000 - lastUpdate;
    const previous = valid;

    valid = sessionValid && canView() && connected && received &&
        lastUpdate > 0 && age >= -10 && age <= HEARTBEAT_TIMEOUT;

    if (previous && !valid) {
        start = "";
        log("Anslutningen avbröts. Väntar på aktuell data.", true);
    }

    if (!previous && valid)
        log("Anslutning till ställverket etablerad.");

    render();
}

function scheduleReconnect() {
    if (reconnectTimer !== null || !auth.currentUser ||
        !sessionValid || !canView()) return;

    const epoch = authGeneration;

    reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        if (epoch !== authGeneration) return;

        if (server.value) subscribe(false);
        else refresh();
    }, RECONNECT_DELAY);
}

function subscribe(clearData = true) {
    unsubscribe(clearData);

    const serverID = server.value;
    render();

    if (!sessionValid || !serverID || !canView()) return;

    const epoch = generation;
    const base = `Railway/Servers/${serverID}`;

    function failure(error) {
        if (epoch !== generation) return;

        unsubscribe(false);
        log("Realtidsanslutningen misslyckades. Försöker igen.", true);
        console.error(error);
        render();
        scheduleReconnect();
    }

    function listen(path, callback) {
        const stop = onValue(ref(db, path), snapshot => {
            if (epoch !== generation) return;
            callback(snapshot.val());
        }, failure);

        if (epoch === generation) subscriptions.push(stop);
        else stop();
    }

    listen(".info/connected", data => {
        connected = data === true;
        updateValidity();
    });

    listen(`${base}/Status`, data => {
        lastUpdate = Number(data?.LastUpdate || 0);
        updateValidity();
    });

    listen(`${base}/Sections`, data => {
        if (!data) {
            received = false;
            return updateValidity();
        }

        const allSignals = Object.create(null);
        const allBlocks = Object.create(null);
        const allSwitches = Object.create(null);

        for (const [area, content] of Object.entries(data)) {
            for (const [category, target, idField, name] of [
                ["Signals", allSignals, "SignalID", "signal"],
                ["Blocks", allBlocks, null, "block"],
                ["Switches", allSwitches, "SwitchID", "växel"]
            ]) {
                for (const [id, object] of Object.entries(content[category] || {})) {
                    const objectID = (idField && object[idField]) || id;

                    if (Object.hasOwn(target, objectID)) {
                        failure(new Error(`Duplicerat ${name}-ID: ${objectID}`));
                        return;
                    }

                    target[objectID] = { ...object, Section: area };
                }
            }
        }

        signals = allSignals;
        blocks = allBlocks;
        switches = allSwitches;
        received = true;

        options(section, ["ALL", ...Object.keys(data)],
            { ALL: "Hela spårnätet" });

        updateValidity();
    });
}

// SERVERLISTA OCH BEHÖRIGHET

async function refresh() {
    if (loading || !auth.currentUser) return;

    loading = true;
    const epoch = authGeneration;
    renderControls();

    try {
        const permission = await api("GetPermissions");
        if (epoch !== authGeneration) return;

        role = permission.role;
        sessionValid = canView();

        if (!sessionValid) {
            unsubscribe();
            return;
        }

        const result = await api("GetServers");
        if (epoch !== authGeneration) return;

        servers = result.servers || {};

        const previousServer = server.value;
        const ids = Object.keys(servers);

        if (previousServer && !ids.includes(previousServer))
            ids.push(previousServer);

        const names = Object.fromEntries(ids.map((id, index) => [
            id, id === "Studio" ? "Studio" : `Spelserver ${index + 1}`
        ]));

        options(server, ids, names);
        updateSections();

        const changed = previousServer !== server.value;

        if (!subscriptions.length || changed) {
            if (changed) {
                selected = null;
                start = "";
            }
            subscribe(changed);
        }

        if (!ids.length) log("Inga aktiva spelservrar.");

        updateValidity();

    } catch (error) {
        if (epoch !== authGeneration) return;

        // Endast autentiseringsfel ska ogiltigförklara sessionen.
        const authenticationError = /session|obehörig användare|inaktivt|tjänstekoden har ändrats/i
            .test(error.message);

        if (error.apiRejected && authenticationError) {
            sessionValid = false;
            unsubscribe(false);
        }

        log(error.message, true);

        if (!subscriptions.length) scheduleReconnect();

    } finally {
        if (epoch === authGeneration) {
            loading = false;
            render();
        }
    }
}

// INDIVIDUELLA KOMMANDOSVAR FRÅN FIREBASE

function waitForCommand(serverID, commandID, requestID, epoch) {
    return new Promise((resolve, reject) => {
        let finished = false;
        let stop = null;
        let timer = null;

        function finish(error, result) {
            if (finished) return;
            finished = true;

            clearTimeout(timer);
            stop?.();
            commandListeners.delete(requestID);

            if (error) reject(error);
            else resolve(result);
        }

        commandListeners.set(requestID, () => {
            finish(new Error("Kommandobevakningen avbröts."));
        });

        timer = setTimeout(() => {
            finish(new Error(
                "Inget slutligt svar. Kontrollera spårplanen."
            ));
        }, COMMAND_TIMEOUT);

        const path = `Railway/Servers/${serverID}/Commands/${commandID}`;

        try {
            stop = onValue(ref(db, path), snapshot => {
                if (epoch !== authGeneration) {
                    finish(new Error("Sessionen har ändrats."));
                    return;
                }

                const data = snapshot.val();

                if (!data) {
                    finish(new Error("Kommandot finns inte längre."));
                    return;
                }

                if (data.Status === "Completed") {
                    finish(null, data);
                } else if (data.Status === "Rejected") {
                    finish(new Error(data.Result || "Manövern avvisades av ställverket."));
                }
            }, error => {
                finish(new Error("Kunde inte läsa kommandosvaret: " + error.message));
            });

            if (finished) stop();

        } catch (error) {
            finish(error);
        }
    });
}

// KOMMANDON

async function command(action, data) {
    if (!valid) return;
    if (action === "SetSwitch" ? !canOperateSwitch() : !canDispatch()) return;

    const serverID = server.value;
    const epoch = authGeneration;
    const keys = commandKeys(action, data, serverID);

    for (const pending of pendingCommands.values()) {
        if (keys.some(key => pending.keys.includes(key))) {
            log("En manöver pågår redan för objektet.");
            return;
        }
    }

    const requestID = Symbol(action);
    pendingCommands.set(requestID, { keys, serverID, action });

    const names = {
        SetRoute: "Tågväg",
        CancelRoute: "Återtagning av tågväg",
        SetSwitch: "Växelomläggning",
        SetLocalControl: "Ändrad växelmanövrering",
        SetSignalAspect: "Manuell signalmanöver",
        ResetSignalAspect: "Återställning av signalautomatik",
        SetBlockOccupied: data.occupied ? "Tvångsbeläggning" : "Tvångsfrigöring",
        ResetBlockOccupied: "Återställning av blockautomatik",
        ClearBlock: "Rensning av tågnummer"
    };

    const name = names[action] || "Manöver";
    render();

    try {
        log(name + " begärd.");

        // Endast ett API-anrop per manöver.
        const result = await api(action, { serverID, ...data });

        if (epoch !== authGeneration) return;

        if (!result.commandID)
            throw new Error("Kommandot saknar CommandID.");

        // Varje kommando har en oberoende Firebase-prenumeration.
        await waitForCommand(serverID, result.commandID, requestID, epoch);

        if (epoch === authGeneration)
            log(name + " genomförd.");

    } catch (error) {
        if (epoch === authGeneration)
            log(name + ": " + error.message, true);

        // Ett misslyckat kommando påverkar inte anslutningen
        // eller andra pågående manövrer.

    } finally {
        pendingCommands.delete(requestID);

        if (epoch === authGeneration) render();
    }
}

// VÄXELMANÖVRERING

function setSwitch(position) {
    if (selected?.type !== "switch") return;

    const sw = switches[selected.id];

    if (!valid || isPending("switch", selected.id) ||
        !canOperateSwitch() || !switchFree(sw) ||
        sw.LocalControl !== false || sw.Position === position) return;

    command("SetSwitch", { switchID: selected.id, position });
}

function setLocal() {
    if (selected?.type !== "switch") return;

    const sw = switches[selected.id];

    if (!valid || isPending("switch", selected.id) ||
        !canDispatch() || !switchFree(sw) ||
        sw.LocalAvailable !== true) return;

    command("SetLocalControl", {
        switchID: selected.id,
        localControl: !sw.LocalControl
    });
}

// HÄNDELSER

nav.addEventListener("click", refresh);

server.onchange = () => {
    selected = null;
    start = "";
    updateSections();
    subscribe();
};

section.onchange = render;
get("Refresh").onclick = refresh;
get("Clear").onclick = clearSelection;
get("Straight").onclick = () => setSwitch(false);
get("Diverging").onclick = () => setSwitch(true);
get("Local").onclick = setLocal;

get("Cancel").onclick = () => {
    const routeID = selectedData()?.RouteID;

    if (routeID && canDispatch() && !isPending("route", routeID))
        command("CancelRoute", { routeID });
};

get("ZoomIn").onclick = () => zoomRailwayMap(get("Map"), 0.25);
get("ZoomOut").onclick = () => zoomRailwayMap(get("Map"), -0.25);
get("Overview").onclick = () => zoomRailwayMap(get("Map"), 0, true);

get("Fullscreen").onclick = async () => {
    try {
        if (document.fullscreenElement) await document.exitFullscreen();
        else await get("Panel").requestFullscreen();
    } catch {
        log("Helskärmsläge är inte tillgängligt.", true);
    }
};

// AUTENTISERING

onAuthStateChanged(auth, user => {
    authGeneration++;
    const epoch = authGeneration;

    permissionSubscription?.();
    permissionSubscription = null;

    unsubscribe();

    for (const cancel of [...commandListeners.values()]) cancel();
    commandListeners.clear();
    pendingCommands.clear();

    loading = sessionValid = false;
    role = start = "";
    selected = null;

    if (user) {
        permissionSubscription = onValue(
            ref(db, `Permissions/${user.uid}/Role`),
            snapshot => {
                if (epoch !== authGeneration) return;

                role = snapshot.val() || "";

                if (!canView()) {
                    sessionValid = false;
                    unsubscribe();
                } else if (!sessionValid) {
                    refresh();
                }

                updateValidity();
            },
            () => {
                if (epoch !== authGeneration) return;

                role = "";
                sessionValid = false;
                unsubscribe();
                render();
            }
        );

        if (page.classList.contains("active")) refresh();
    }

    render();
});

// AUTOMATISK ANSLUTNINGSKONTROLL

function activePage() {
    return page.classList.contains("active") &&
        !document.hidden && !!auth.currentUser;
}

setInterval(() => {
    const age = Date.now() / 1000 - lastUpdate;

    if (valid && age > HEARTBEAT_TIMEOUT)
        updateValidity();
}, 1000);

setInterval(() => {
    if (activePage() && !loading && !valid) refresh();
}, 10000);

setInterval(() => {
    if (activePage()) refresh();
}, REFRESH_INTERVAL);

window.addEventListener("online", () => {
    if (auth.currentUser) refresh();
});

options(section, ["ALL"], { ALL: "Hela spårnätet" });
log("Ställverket startat.");
render();