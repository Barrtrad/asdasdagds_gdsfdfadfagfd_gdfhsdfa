






import { getRailwayLayout } from "./railwayLayout.js";

const NS = "http://www.w3.org/2000/svg";
const cache = new WeakMap();

const C = {
    unknown: "#454b50",
    free: "#aeb4b8",
    occupied: "#ed5555",
    reserved: "#65d88b",
    local: "#eac34f",
    selected: "#69aaff",
    background: "#101416"
};

// ==========================================
// SVG HELPERS
// ==========================================

function svg(type, attributes = {}, text) {

    const element = document.createElementNS(NS, type);

    for (const [key, value] of Object.entries(attributes)) {
        element.setAttribute(key, value);
    }

    if (text !== undefined) {
        element.textContent = text;
    }

    return element;
}

function attr(element, key, value) {

    value = String(value);

    if (element.getAttribute(key) !== value) {
        element.setAttribute(key, value);
    }
}

function text(element, value) {

    if (element.textContent !== String(value)) {
        element.textContent = value;
    }
}

function label(x, y, value, size = 16) {

    return svg("text", {
        x,
        y,
        fill: "#b8bec2",
        "font-size": size,
        "text-anchor": "middle",
        "pointer-events": "none"
    }, value);
}

function track(points, width = 6) {

    return svg("polyline", {
        points: points.map(p => p.join(",")).join(" "),
        fill: "none",
        stroke: C.unknown,
        "stroke-width": width,
        "stroke-linejoin": "round"
    });
}

function contextClickable(element, callback) {
    element.addEventListener("contextmenu", event => {
        event.preventDefault(); event.stopPropagation(); callback(event);
    });
}
function manualMarker(x, y) {
    return svg("text", {x,y,fill:C.local,"font-size":16,"font-weight":"bold","text-anchor":"middle","pointer-events":"none",visibility:"hidden"}, "M");
}
function clickable(element, callback, name) {

    element.setAttribute("role", "button");
    element.setAttribute("tabindex", "0");
    element.setAttribute("aria-label", name);

    element.classList.add("railway-map-object");

    element.addEventListener("click", callback);

    element.addEventListener("keydown", event => {

        if (event.key === "Enter" || event.key === " ") {

            event.preventDefault();

            callback();
        }
    });
}

// ==========================================
// TRAIN INFORMATION
// ==========================================

export function trainInfo(block) {

    try {

        const data =
            typeof block?.TrainInformation === "string"
                ? JSON.parse(block.TrainInformation)
                : block?.TrainInformation;

        return Array.isArray(data) ? data : [];

    } catch {

        return [];
    }
}

// ==========================================
// CREATE MAP
// ==========================================

function createMap(container, section, layout, serverID) {

    container.replaceChildren();

    const state = {
        section,
        serverID,
        layout,

        blocks: new Map(),
        signals: new Map(),
        switches: new Map(),

        callbacks: {},
        zoom: 1
    };

    cache.set(container, state);

    if (!layout.signals.length) {

        container.textContent =
            "Väntar på spårplan från Roblox...";

        return state;
    }

    const map = svg("svg", {
        viewBox: `0 0 ${layout.width} ${layout.height}`,
        class: "railway-map-svg"
    });

    state.svg = map;

    const tracks = svg("g");
    const objects = svg("g");
    const trains = svg("g");

    map.append(tracks, objects, trains);

    for (const item of layout.labels || []) {

        map.prepend(
            label(item.x, item.y, item.text, 20)
        );
    }

    // ======================================
    // BLOCKS
    // ======================================

    for (const block of layout.blocks || []) {

        const line = track(block.points);
        const hit = track(block.points, 32);

        attr(hit, "stroke", "transparent");

        const first = block.points[0];
        const last = block.points.at(-1);

        const x = (first[0] + last[0]) / 2;
        const y = (first[1] + last[1]) / 2;

        const trainGroup = svg("g");
        const manual = manualMarker(x, y - 15);
        objects.append(manual);
        contextClickable(hit, event => state.callbacks.blockContext?.(event, block.id));

        clickable(hit, () => {

            state.callbacks.block?.(block.id);

        }, "Spårledning");

        tracks.append(line, hit);
        trains.append(trainGroup);

        state.blocks.set(block.id, {
            line,
            trainGroup,
            manual,
            x,
            y,
            signature: ""
        });
    }

    // ======================================
    // SWITCHES
    // ======================================

    for (const sw of layout.switches || []) {

        const straight = track(sw.straight);
        const diverging = track(sw.diverging);

        const group = svg("g", {
            transform: `translate(${sw.x} ${sw.y})`
        });

        const hit = svg("circle", {
            r: 30,
            fill: "transparent"
        });

        const marker = svg("circle", {
            r: 10,
            fill: C.background,
            stroke: C.unknown,
            "stroke-width": 3
        });

        const indicator = svg("path", {
            d: "M-15 24 H15",
            stroke: C.unknown,
            "stroke-width": 4,
            fill: "none"
        });

        const title = svg("title", {}, "Växel");

        group.append(
            hit,
            marker,
            indicator,
            title
        );

        clickable(group, () => {

            state.callbacks.switch?.(sw.id);

        }, "Växel");

        tracks.append(straight, diverging);
        objects.append(group);

        state.switches.set(sw.id, {
            straight,
            diverging,
            marker,
            indicator,
            title
        });
    }

    // ======================================
    // SIGNALS
    // ======================================

    for (const signal of layout.signals || []) {

        const direction =
            signal.direction === "left" ? -1 : 1;

        const group = svg("g", {
            transform: `
                translate(${signal.x} ${signal.y})
                rotate(${direction === -1 ? 180 : 0})
            `
        });

        const hit = svg("rect", {
            x: -30,
            y: -65,
            width: 60,
            height: 70,
            fill: "transparent"
        });

        const pole = svg("path", {
            d: "M0 0 V-24",
            stroke: C.free,
            "stroke-width": 2
        });

        const housing = svg("rect", {
            x: -21,
            y: -48,
            width: 42,
            height: 24,
            rx: 2,
            fill: "#242a2e",
            stroke: C.free,
            "stroke-width": 2
        });

        const lamp = svg("circle", {
            cx: 10,
            cy: -36,
            r: 7,
            fill: C.unknown
        });

        const arrow = svg("path", {
            d: "M-13 -43 L-3 -36 L-13 -29 Z",
            fill: C.free
        });

        const manual = manualMarker(0, -57);
        if (direction === -1) attr(manual, "transform", "rotate(180 0 -57)");
        contextClickable(group, event => state.callbacks.signalContext?.(event, signal.id));
        const title = svg("title", {}, "Signal");

        group.append(
            hit,
            pole,
            housing,
            lamp,
            arrow,
            manual,
            title
        );

        clickable(group, () => {

            state.callbacks.signal?.(signal.id);

        }, "Signal");

        objects.append(group);

        state.signals.set(signal.id, {
            housing,
            lamp,
            manual,
            title
        });
    }

    container.append(map);

    return state;
}

// ==========================================
// UPDATE TRAINS
// ==========================================

function updateTrains(block, data, callback, contextCallback) {

    const trains = data
        ? trainInfo(data)
        : [];

    const signature = JSON.stringify(trains);

    if (signature === block.signature) {
        return;
    }

    block.signature = signature;

    block.trainGroup.replaceChildren();

    trains.forEach((train, index) => {

        const x = block.x;
        const y = block.y + 55 + index * 36;

        const group = svg("g");

        group.append(

            svg("rect", {
                x: x - 58,
                y: y - 22,
                width: 116,
                height: 30,
                rx: 2,
                fill: "#351e21",
                stroke: C.occupied
            }),

            label(
                x,
                y,
                train.TrainNumber || "—",
                19
            )
        );

        clickable(
            group,
            callback,
            "Tåginformation"
        );

        contextClickable(group, contextCallback);
        block.trainGroup.append(group);
    });
}

// ==========================================
// RENDER MAP
// ==========================================

export function renderRailwayMap(container, config) {

    const {
        section,
        serverID,
        valid,
        blocks = {},
        signals = {},
        switches = {},
        selected,
        start
    } = config;

    let state = cache.get(container);

    let layout;

    // Behåll befintlig karta vid ett tillfälligt
    // anslutningsavbrott inom samma område.

    if (
        !Object.keys(signals).length &&
        state?.section === section &&
        state?.serverID === serverID &&
        state?.layout?.signals.length
    ) {

        layout = state.layout;

    } else {

        layout = getRailwayLayout(
            section,
            signals,
            blocks,
            switches
        );
    }

    // Bygg endast om kartan när topologin ändras.

    if (
        !state ||
        state.section !== section ||
        state.serverID !== serverID ||
        state.layout !== layout
    ) {

        state = createMap(
            container,
            section,
            layout,
            serverID
        );
    }

    state.callbacks = config.callbacks || {};

    // ======================================
    // BLOCK OCCUPANCY
    // ======================================

    for (const [id, block] of state.blocks) {

        const data = valid ? blocks[id] : null;

        let color = C.unknown;

        if (data?.Occupied === true) {

            color = C.occupied;

        } else if (data?.Occupied === false) {

            color = data.RouteID
                ? C.reserved
                : C.free;
        }

        attr(block.line, "stroke", color);

        attr(
            block.line,
            "stroke-width",

            selected?.type === "block" &&
            selected.id === id
                ? 10
                : 6
        );

        attr(block.manual, "visibility", data?.Manual === true ? "visible" : "hidden");
        updateTrains(block, data, () => {

            state.callbacks.block?.(id);
        }, event => state.callbacks.blockContext?.(event, id));
    }

    // ======================================
    // SIGNAL ASPECTS
    // ======================================

    for (const [id, signal] of state.signals) {

        const data = valid ? signals[id] : null;

        const aspect = data?.Aspect || "";
        const color = aspect === "Stop" || aspect === "DvargStopp" ? C.occupied
            : aspect.startsWith("Kor") || aspect.startsWith("VantaKor") ? C.reserved
            : aspect === "VantaStopp" ? C.local
            : aspect.startsWith("RorelseTillaten") ? "#ffffff" : C.unknown;
        attr(signal.manual, "visibility", data?.Manual === true ? "visible" : "hidden");

        const marked =
            id === start ||

            (
                selected?.type === "signal" &&
                selected.id === id
            );

        attr(signal.lamp, "fill", color);

        attr(
            signal.housing,
            "stroke",
            marked ? C.selected : C.free
        );

        attr(
            signal.housing,
            "stroke-width",
            marked ? 4 : 2
        );

        text(
            signal.title,
            (data?.Aspect || "Okänt signalbesked") + (data?.Manual ? " · Manuell styrning" : "")
        );
    }

    // ======================================
    // SWITCH POSITIONS
    // ======================================

    for (const [id, sw] of state.switches) {

        const data = valid ? switches[id] : null;

        const known =
            typeof data?.Position === "boolean" &&
            typeof data?.Occupied === "boolean" &&
            typeof data?.LocalControl === "boolean";

        const position = data?.Position === true;

        const occupied = data?.Occupied === true || data?.ActualOccupied === true;

        const locked =
            data?.Locked === true ||
            !!data?.RouteID;

        let color = C.unknown;

        if (known) {

            color = occupied
                ? C.occupied

                : locked
                    ? C.reserved

                    : data.LocalControl
                        ? C.local

                        : C.free;
        }

        attr(
            sw.straight,
            "stroke",

            occupied
                ? C.occupied

                : known && !position
                    ? color
                    : C.unknown
        );

        attr(
            sw.diverging,
            "stroke",

            occupied
                ? C.occupied

                : known && position
                    ? color
                    : C.unknown
        );

        attr(
            sw.straight,
            "stroke-width",
            known && !position ? 7 : 4
        );

        attr(
            sw.diverging,
            "stroke-width",
            known && position ? 7 : 4
        );

        const marked =
            selected?.type === "switch" &&
            selected.id === id;

        attr(
            sw.marker,
            "stroke",
            marked ? C.selected : color
        );

        attr(
            sw.indicator,
            "stroke",
            color
        );

        attr(
            sw.indicator,
            "d",

            position
                ? "M-15 15 L15 35"
                : "M-15 24 H15"
        );

        text(
            sw.title,

            !known
                ? "Okänt växelläge"

                : occupied
                    ? "Belagd växel"

                    : locked
                        ? "Låst växel"

                        : data.LocalControl
                            ? "Lokalfrigiven växel"

                            : position
                                ? "Sidoläge"
                                : "Rakläge"
        );
    }
}

// ==========================================
// ZOOM
// ==========================================

export function zoomRailwayMap(
    container,
    change = 0,
    reset = false
) {

    const state = cache.get(container);

    if (!state?.svg) {
        return;
    }

    state.zoom = reset

        ? 1

        : Math.max(
            1,
            Math.min(4, state.zoom + change)
        );

    const { width, height } = state.layout;

    const w = width / state.zoom;
    const h = height / state.zoom;

    attr(
        state.svg,
        "viewBox",
        `${(width-w)/2} ${(height-h)/2} ${w} ${h}`
    );
}




