import { getAuth } from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js';
import { renderRailwayMap, trainInfo } from './railwayMap.js';

const auth = getAuth();

const API_URL = 'https://script.google.com/macros/s/AKfycbxpO-JNiCblMe7N16cPYhnOG_cWm1hS4_hYcMFKQiLtakfGxfPXP_OJ2oTJRoX4yw31qQ/exec';

let role = 'Employee';
let busy = false;
let refreshing = false;
let valid = false;

let start = '';
let end = '';
let selectedSwitch = '';

let servers = {};
let signals = {};
let blocks = {};
let switches = {};

let generation = 0;
let pendingRefresh = false;
let renderedSignature = '';

const sleep = ms => new Promise(r => setTimeout(r, ms));

// API

async function api(action, data = {}) {

    const user = auth.currentUser;
    const sessionID = sessionStorage.getItem('railwaySession');

    if (!user || !sessionID) {
        throw new Error('Session saknas. Logga in igen.');
    }

    const response = await fetch(API_URL, {
        method: 'POST',

        headers: {
            'Content-Type': 'text/plain;charset=utf-8'
        },

        body: JSON.stringify({
            ...data,
            action,
            idToken: await user.getIdToken(),
            sessionID
        }),

        signal: AbortSignal.timeout(30000)
    });

    if (!response.ok) {
        throw new Error('HTTP-fel: ' + response.status);
    }

    const result = await response.json();

    if (result.success !== true) {
        throw new Error(
            result.message || 'Anropet misslyckades: ' + action
        );
    }

    return result;
}

// NAVIGATION

const nav = document.createElement('button');

nav.type = 'button';
nav.className = 'nav-item';

nav.setAttribute(
    'onclick',
    "showPage('stallverk')"
);

nav.innerHTML = `
    <i data-lucide="waypoints"></i>
    <span>Ställverk</span>
`;

document.querySelector('.sidebar-navigation').append(nav);

// PAGE

const page = document.createElement('div');

page.id = 'stallverk';
page.className = 'page';

page.innerHTML = `
    <div class="breadcrumb">
        Personalportalen / Ställverk
    </div>

    <div class="welcome-section">
        <h1>Ställverk</h1>
        <p>Övervakning och trafikledning av järnvägsnätet.</p>
    </div>

    <div class="railway-panel">

        <div class="railway-header">
            <div>
                <h2>TRAFIKLEDNING</h2>
                <span id="railwayRole">Behörighet: —</span>
            </div>

            <span id="railwayConnection">Ej ansluten</span>
        </div>

        <div class="railway-toolbar">

            <label class="railway-field">
                Server
                <select id="railwayServer"></select>
            </label>

            <label class="railway-field">
                Trafikledningsområde
                <select id="railwaySection"></select>
            </label>

            <button id="railwayRefresh">
                Uppdatera
            </button>

        </div>

        <div class="railway-workspace">

            <div id="railwayMap" class="railway-map"></div>

            <div class="railway-legend">
                <span><i class="legend-free"></i> Fritt</span>
                <span><i class="legend-unknown"></i> Okänt / ej valt växelläge</span>
                <span><i class="legend-reserved"></i> Reserverat / låst</span>
                <span><i class="legend-occupied"></i> Belagt</span>
                <span><i class="legend-local"></i> Lokalfrigivet</span>
            </div>

            <div id="railwaySwitchPanel"
                 class="railway-switch-panel"
                 hidden>

                <div class="railway-switch-header">

                    <div>
                        <small>VÄXELMANÖVRERING</small>
                        <h3 id="railwaySwitchName">—</h3>
                    </div>

                    <button id="railwayCloseSwitch">
                        Stäng
                    </button>

                </div>

                <div class="railway-switch-information">

                    <div>
                        <small>Växelläge</small>
                        <strong id="railwaySwitchPosition">—</strong>
                    </div>

                    <div>
                        <small>Status</small>
                        <strong id="railwaySwitchStatus">—</strong>
                    </div>

                    <div>
                        <small>Manövrering</small>
                        <strong id="railwaySwitchControl">—</strong>
                    </div>

                </div>

                <div class="railway-switch-actions">

                    <button id="railwaySwitchStraight">
                        Rakläge
                    </button>

                    <button id="railwaySwitchDiverging">
                        Sidoläge
                    </button>

                    <button id="railwaySwitchLocal">
                        Lokalfrigivning
                    </button>

                </div>

                <div id="railwaySwitchReason"
                     class="railway-switch-reason">
                </div>

            </div>

            <h3>Signaler</h3>
            <div id="railwaySignals" class="railway-signals"></div>

            <h3>Växlar</h3>
            <div id="railwaySwitches" class="railway-switches"></div>

            <h3>Spårblock</h3>
            <div id="railwayBlocks" class="railway-blocks"></div>

        </div>

        <div class="railway-controls">

            <label class="railway-field">
                Startsignal
                <input id="railwayStart" readonly>
            </label>

            <label class="railway-field">
                Slutsignal
                <input id="railwayEnd" readonly>
            </label>

            <button id="railwaySetRoute" disabled>
                Lägg tågväg
            </button>

            <button id="railwayClearSelection">
                Rensa val
            </button>

        </div>

        <div class="railway-controls">

            <label class="railway-field">
                Aktiv tågväg
                <select id="railwayRouteID"></select>
            </label>

            <button id="railwayCancelRoute" disabled>
                Annullera tågväg
            </button>

        </div>

        <div id="railwayMessage" role="status">
            Välj en server för att börja.
        </div>

    </div>
`;

document.querySelector('.main-content').append(page);

window.lucide?.createIcons();

const get = id =>
    document.getElementById('railway' + id);

const server = get('Server');
const section = get('Section');
const route = get('RouteID');

const canDispatch = () =>
    ['Admin', 'Dispatcher'].includes(role);

// HELPERS

function message(text, error = false) {

    get('Message').textContent = text;

    get('Message').style.color =
        error ? '#ff7777' : '#c5cbd3';
}

function options(select, values) {

    const old = select.value;

    const current = Array.from(
        select.options,
        o => o.value
    );

    if (
        JSON.stringify(current) === JSON.stringify(values)
    ) {
        return;
    }

    select.replaceChildren();

    for (const value of values) {

        const option = document.createElement('option');

        option.value = value;
        option.textContent = value || 'Välj tågväg';

        select.append(option);
    }

    if (values.includes(old)) {
        select.value = old;
    }
}

function switchLocked(sw) {
    return sw.Locked === true || !!sw.RouteID;
}

function switchAvailable(sw) {
    return !!sw && typeof sw.Position === 'boolean';
}

function switchStatus(sw) {

    if (!switchAvailable(sw)) return 'Okänd';

    if (sw.Occupied === true) return 'Belagd';

    if (switchLocked(sw)) return 'Låst';

    if (sw.LocalControl === true) return 'Lokalfrigiven';

    return 'Fri';
}

function switchClass(sw) {

    if (!switchAvailable(sw)) return 'unknown';

    if (sw.Occupied === true) return 'occupied';

    if (switchLocked(sw)) return 'reserved';

    if (sw.LocalControl === true) return 'local';

    return 'free';
}

// CONTROLS

function controls() {

    server.disabled = busy;
    section.disabled = busy;

    get('Refresh').disabled = busy;

    get('SetRoute').disabled =
        busy ||
        !valid ||
        !canDispatch() ||
        !start ||
        !end ||
        start === end;

    get('CancelRoute').disabled =
        busy ||
        !valid ||
        !canDispatch() ||
        !route.value;

    get('ClearSelection').disabled = busy;

    updateSwitchPanel();
}

// SWITCH PANEL

function selectSwitch(id) {

    if (!valid || !Object.hasOwn(switches, id)) {
        return;
    }

    selectedSwitch = id;

    selection();
}

function closeSwitch() {

    selectedSwitch = '';

    selection();
}

function updateSwitchPanel() {

    const panel = get('SwitchPanel');

    const sw = selectedSwitch
        ? switches[selectedSwitch]
        : null;

    panel.hidden = !valid || !sw;

    if (panel.hidden) {
        return;
    }

    const available = switchAvailable(sw);
    const locked = switchLocked(sw);

    // Saknad beläggningsinformation blockerar manöver.

    const occupied = sw.Occupied !== false;

    const local = sw.LocalControl === true;

    const position = sw.Position === true;

    const blocked =
        busy ||
        !valid ||
        !available ||
        !canDispatch() ||
        locked ||
        occupied;

    get('SwitchName').textContent = selectedSwitch;

    get('SwitchPosition').textContent =
        available
            ? position ? 'Sidoläge' : 'Rakläge'
            : 'Okänd';

    get('SwitchStatus').textContent = switchStatus(sw);

    get('SwitchStatus').className =
        'switch-text-' + switchClass(sw);

    get('SwitchControl').textContent =
        local ? 'Lokal' : 'Central';

    const straight = get('SwitchStraight');
    const diverging = get('SwitchDiverging');
    const localButton = get('SwitchLocal');

    straight.classList.toggle(
        'active-position',
        available && !position
    );

    diverging.classList.toggle(
        'active-position',
        available && position
    );

    straight.disabled =
        blocked || local || !position;

    diverging.disabled =
        blocked || local || position;

    localButton.hidden = sw.LocalAvailable !== true;

    localButton.disabled =
        blocked || sw.LocalAvailable !== true;

    localButton.textContent =
        local
            ? 'Återta central manövrering'
            : 'Lokalfrigivning';

    localButton.classList.toggle(
        'local-active',
        local
    );

    let reason = 'Växeln kan manövreras centralt.';

    if (!available) {
        reason = 'Växelläget är okänt.';
    } else if (!canDispatch()) {
        reason = 'Du saknar manöverbehörighet.';
    } else if (busy) {
        reason = 'Väntar på svar från Roblox...';
    } else if (occupied) {
        reason = 'Växelblocket är belagt eller har okänd status.';
    } else if (locked) {
        reason = 'Växeln är låst av en tågväg.';
    } else if (local) {
        reason = 'Växeln är frigiven för lokal manövrering.';
    }

    get('SwitchReason').textContent = reason;
}

// SELECTION

function selection() {

    get('Start').value = start;
    get('End').value = end;

    get('Signals').querySelectorAll('button')
        .forEach(button => {

            button.classList.toggle(
                'selected',
                [start, end].includes(button.dataset.id)
            );
        });

    get('Switches').querySelectorAll('button')
        .forEach(button => {

            button.classList.toggle(
                'selected',
                button.dataset.id === selectedSwitch
            );
        });

    renderRailwayMap(
        get('Map'),
        section.value,
        signals,
        blocks,
        start,
        end,
        selectSignal,
        valid,
        canDispatch() && !busy,
        switches,
        selectedSwitch,
        selectSwitch
    );

    controls();
}

function selectSignal(id) {

    if (
        !valid ||
        busy ||
        !canDispatch() ||
        !Object.hasOwn(signals, id)
    ) {
        return;
    }

    if (!start || end) {

        start = id;
        end = '';

    } else if (start !== id) {

        end = id;

    }

    selection();
}

function clearSelection() {

    start = '';
    end = '';

    selection();
}

function connection() {

    get('Connection').textContent =
        valid ? '● Ansluten' : '● Ej ansluten';

    get('Connection').style.color =
        valid ? '#65d88b' : '#ff7777';
}

// DATA SIGNATURE

function signature() {

    return JSON.stringify(
        [
            valid,
            server.value,
            section.value,
            role,
            busy,
            signals,
            blocks,
            switches
        ],

        (_, value) =>
            value &&
            typeof value === 'object' &&
            !Array.isArray(value)

                ? Object.fromEntries(
                    Object.keys(value)
                        .sort()
                        .map(key => [key, value[key]])
                )

                : value
    );
}

// RENDER

function render() {

    const currentSignature = signature();

    // Behåll listorna om informationen inte har ändrats.

    if (currentSignature === renderedSignature) {

        connection();
        selection();

        return;
    }

    renderedSignature = currentSignature;

    const sc = get('Signals');
    const bc = get('Blocks');
    const wc = get('Switches');

    sc.replaceChildren();
    bc.replaceChildren();
    wc.replaceChildren();

    if (!valid) {

        sc.textContent = 'Ingen aktuell data';
        bc.textContent = 'Ingen aktuell data';
        wc.textContent = 'Ingen aktuell data';

        options(route, ['']);

        connection();
        selection();

        return;
    }

    // SIGNALS

    for (const [id, signal] of Object.entries(signals)) {

        const button = document.createElement('button');

        button.type = 'button';
        button.className = 'railway-signal';
        button.dataset.id = id;

        button.disabled = !canDispatch() || busy;

        const lamp = document.createElement('span');

        lamp.className = 'railway-lamp ' + (
            signal.Aspect === 'Stop'
                ? 'stop'
                : signal.Aspect?.startsWith('Kor')
                    ? 'proceed'
                    : ''
        );

        const name = document.createElement('strong');
        name.textContent = id;

        const aspect = document.createElement('small');
        aspect.textContent = signal.Aspect || 'Okänd';

        button.append(lamp, name, aspect);

        button.onclick = () => selectSignal(id);

        sc.append(button);
    }

    // SWITCHES

    for (const [id, sw] of Object.entries(switches)) {

        const button = document.createElement('button');

        button.type = 'button';
        button.dataset.id = id;

        button.className =
            'railway-switch-card ' + switchClass(sw);

        const indicator = document.createElement('span');

        indicator.className = 'railway-switch-indicator';

        indicator.textContent =
            !switchAvailable(sw)
                ? '?'
                : sw.Position ? '↗' : '→';

        const name = document.createElement('strong');
        name.textContent = id;

        const position = document.createElement('small');

        position.textContent =
            !switchAvailable(sw)
                ? 'Okänd'
                : sw.Position ? 'Sidoläge' : 'Rakläge';

        const status = document.createElement('small');

        status.textContent = switchStatus(sw);

        button.append(
            indicator,
            name,
            position,
            status
        );

        button.onclick = () => selectSwitch(id);

        wc.append(button);
    }

    // BLOCKS

    for (const [id, block] of Object.entries(blocks)) {

        const element = document.createElement('div');

        element.className = 'railway-block ' + (
            block.Occupied
                ? 'occupied'
                : block.RouteID
                    ? 'reserved'
                    : 'free'
        );

        const name = document.createElement('strong');
        name.textContent = id;

        const status = document.createElement('small');

        status.textContent =
            block.Occupied
                ? 'Belagt'
                : block.RouteID
                    ? 'Reserverat'
                    : 'Fritt';

        element.append(name, status);

        for (const train of trainInfo(block)) {

            const info = document.createElement('div');

            info.className = 'railway-train';

            info.textContent =
                'Tåg ' +
                (train.TrainNumber || 'Okänt') +
                (train.Destination
                    ? ' → ' + train.Destination
                    : '');

            element.append(info);
        }

        bc.append(element);
    }

    if (!sc.children.length) {
        sc.textContent = 'Inga signaler';
    }

    if (!bc.children.length) {
        bc.textContent = 'Inga block';
    }

    if (!wc.children.length) {
        wc.textContent = 'Inga växlar';
    }

    options(route, [
        '',
        ...new Set(
            [
                ...Object.values(signals),
                ...Object.values(blocks),
                ...Object.values(switches)
            ]
                .map(item => item.RouteID)
                .filter(Boolean)
        )
    ]);

    connection();
    selection();
}

// INVALIDATE

function invalidate() {

    valid = false;

    signals = {};
    blocks = {};
    switches = {};

    render();
}

function sections() {

    options(
        section,
        servers[server.value]?.Sections || []
    );
}

// LOAD DATA

async function loadData(epoch = generation) {

    const serverID = server.value;
    const area = section.value;

    if (!serverID || !area) {

        invalidate();

        message('Inga aktiva servrar eller områden.');

        return;
    }

    const result = await api('GetRailwayData', {
        serverID,
        section: area
    });

    if (epoch !== generation) {
        return;
    }

    signals = Object.fromEntries(
        Object.entries(result.data?.Signals || {})
            .map(([id, signal]) => [
                signal.SignalID || id,
                signal
            ])
    );

    blocks = result.data?.Blocks || {};

    switches = Object.fromEntries(
        Object.entries(result.data?.Switches || {})
            .map(([id, sw]) => [
                sw.SwitchID || id,
                sw
            ])
    );

    valid = true;
}

// REFRESH

async function refresh(full = false) {

    if (busy) {
        return;
    }

    if (refreshing) {

        pendingRefresh = pendingRefresh || full;

        return;
    }

    refreshing = true;

    const epoch = generation;

    try {

        if (full || !server.value) {

            const permission = await api('GetPermissions');
            const result = await api('GetServers');

            if (epoch !== generation) {
                return;
            }

            const oldServer = server.value;
            const oldSection = section.value;

            role = permission.role;

            get('Role').textContent =
                'Behörighet: ' + role;

            servers = result.servers || {};

            options(server, Object.keys(servers));

            sections();

            if (
                oldServer !== server.value ||
                oldSection !== section.value
            ) {

                if (oldServer !== server.value) {
                    start = '';
                    end = '';
                }

                selectedSwitch = '';

                invalidate();
            }
        }

        await loadData(epoch);

        if (epoch === generation && valid) {

            message(
                'Senast uppdaterad: ' +
                new Date().toLocaleTimeString('sv-SE')
            );
        }

    } catch (error) {

        if (epoch === generation) {

            invalidate();

            message(error.message, true);
        }

    } finally {

        refreshing = false;

        if (epoch === generation) {
            render();
        }

        if (pendingRefresh && !busy) {

            pendingRefresh = false;

            refresh(true);
        }
    }
}

// COMMANDS

async function command(action, data) {

    if (busy || !valid || !canDispatch()) {
        return;
    }

    generation++;

    busy = true;

    render();

    const serverID = server.value;

    try {

        message('Skickar kommando till Roblox...');

        const result = await api(action, {
            serverID,
            ...data
        });

        message(
            'Väntar på Roblox: ' + result.commandID
        );

        let done = false;
        let successMessage = 'Kommandot genomfört.';

        for (let i = 0; i < 10; i++) {

            await sleep(2000);

            const { command: response } =
                await api('GetCommandStatus', {
                    serverID,
                    commandID: result.commandID
                });

            if (response.Status === 'Rejected') {

                throw new Error(
                    response.Result || 'Kommandot avvisades.'
                );
            }

            if (response.Status === 'Completed') {

                done = true;

                switch (action) {

                    case 'SetRoute':

                        successMessage =
                            'Tågväg lagd: ' + response.Result;

                        break;

                    case 'CancelRoute':

                        successMessage =
                            'Tågvägen har annullerats.';

                        break;

                    case 'SetSwitch':

                        successMessage =
                            data.switchID +
                            ' omlagd till ' +
                            (data.position
                                ? 'sidoläge.'
                                : 'rakläge.');

                        break;

                    case 'SetLocalControl':

                        successMessage =
                            data.switchID +
                            (data.localControl
                                ? ' lokalfrigiven.'
                                : ' återtagen för central manövrering.');

                        break;
                }

                break;
            }
        }

        if (!done) {

            throw new Error(
                'Inget slutligt svar. Kontrollera kommandot ' +
                result.commandID +
                ' innan nytt försök.'
            );
        }

        if (
            action === 'SetRoute' ||
            action === 'CancelRoute'
        ) {

            start = '';
            end = '';
        }

        await loadData();

        message(successMessage);

    } catch (error) {

        invalidate();

        message(error.message, true);

    } finally {

        busy = false;

        render();

        if (pendingRefresh && !refreshing) {

            pendingRefresh = false;

            refresh(true);
        }
    }
}

// SWITCH COMMANDS

function setSwitch(position) {

    const sw = switches[selectedSwitch];

    if (
        !valid ||
        busy ||
        !canDispatch() ||
        !switchAvailable(sw) ||
        sw.Occupied !== false ||
        switchLocked(sw) ||
        sw.LocalControl !== false ||
        sw.Position === position
    ) {
        return;
    }

    command('SetSwitch', {
        switchID: selectedSwitch,
        position
    });
}

function setLocalControl() {

    const sw = switches[selectedSwitch];

    if (
        !valid ||
        busy ||
        !canDispatch() ||
        !switchAvailable(sw) ||
        sw.Occupied !== false ||
        switchLocked(sw) ||
        sw.LocalAvailable !== true ||
        typeof sw.LocalControl !== 'boolean'
    ) {
        return;
    }

    command('SetLocalControl', {
        switchID: selectedSwitch,
        localControl: !sw.LocalControl
    });
}

// EVENTS

nav.addEventListener('click', () => refresh(true));

server.onchange = () => {

    generation++;

    start = '';
    end = '';
    selectedSwitch = '';

    sections();
    invalidate();
    refresh(true);
};

section.onchange = () => {

    generation++;

    selectedSwitch = '';

    invalidate();
    refresh(true);
};

route.onchange = controls;

get('Refresh').onclick = () => refresh(true);

get('ClearSelection').onclick = clearSelection;

get('CloseSwitch').onclick = closeSwitch;

get('SwitchStraight').onclick = () => setSwitch(false);

get('SwitchDiverging').onclick = () => setSwitch(true);

get('SwitchLocal').onclick = setLocalControl;

get('SetRoute').onclick = () => {

    if (start && end && start !== end) {

        command('SetRoute', {
            startSignal: start,
            endSignal: end
        });
    }
};

get('CancelRoute').onclick = () => {

    if (route.value) {

        command('CancelRoute', {
            routeID: route.value
        });
    }
};

// AUTOMATIC REFRESH

let count = 0;

async function poll() {

    try {

        if (
            page.classList.contains('active') &&
            !document.hidden &&
            auth.currentUser &&
            !busy &&
            !refreshing
        ) {

            await refresh(++count % 6 === 0);
        }

    } finally {

        setTimeout(poll, 5000);
    }
}

setTimeout(poll, 5000);

render();