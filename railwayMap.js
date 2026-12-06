import { railwayLayouts } from "./railwayLayout.js";

const SVG_NS = "http://www.w3.org/2000/svg";
const mapCache = new WeakMap();

const COLORS = {
    unknown: "#444b55",
    free: "#8a949f",
    occupied: "#ed5555",
    reserved: "#65d88b",
    local: "#eac34f",
    selected: "#69aaff"
};

function createSVG(type, attributes = {}, text) {
    const element = document.createElementNS(SVG_NS, type);

    for (const [key, value] of Object.entries(attributes)) {
        element.setAttribute(key, value);
    }

    if (text !== undefined) {
        element.textContent = text;
    }

    return element;
}

function setAttribute(element, key, value) {
    value = String(value);

    if (element.getAttribute(key) !== value) {
        element.setAttribute(key, value);
    }
}

function setText(element, value) {
    value = String(value);

    if (element.textContent !== value) {
        element.textContent = value;
    }
}

function createText(x, y, value, size = 14) {
    return createSVG("text", {
        x,
        y,
        fill: "#dce1e8",
        "font-size": size,
        "text-anchor": "middle",
        "font-family": "DM Sans, sans-serif",
        "pointer-events": "none"
    }, value);
}

function createTrack(points) {
    return createSVG("polyline", {
        points: points.map(p => p.join(",")).join(" "),
        fill: "none",
        stroke: COLORS.unknown,
        "stroke-width": 7,
        "stroke-linejoin": "round",
        class: "railway-map-track"
    });
}

export function trainInfo(block) {
    try {
        const trains =
            typeof block.TrainInformation === "string"
                ? JSON.parse(block.TrainInformation)
                : block.TrainInformation;

        return Array.isArray(trains) ? trains : [];
    } catch {
        return [];
    }
}

function bindClick(element, callback) {
    element.addEventListener("click", callback);

    element.addEventListener("keydown", event => {
        if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            callback();
        }
    });
}

function createMap(container, section) {

    container.replaceChildren();

    const state = {
        section,
        signals: new Map(),
        blocks: new Map(),
        switches: new Map(),
        enabled: false,
        onClick: null,
        onSwitchClick: null,
        note: null
    };

    mapCache.set(container, state);

    const layout = Object.hasOwn(railwayLayouts, section)
        ? railwayLayouts[section]
        : null;

    if (!layout) {
        container.textContent =
            "Ingen spårplan har konfigurerats.";
        return state;
    }

    const svg = createSVG("svg", {
        viewBox: `0 0 ${layout.width} ${layout.height}`,
        class: "railway-map-svg"
    });

    // BACKGROUND

    const defs = createSVG("defs");

    const pattern = createSVG("pattern", {
        id: "railwayGrid",
        width: 25,
        height: 25,
        patternUnits: "userSpaceOnUse"
    });

    pattern.append(createSVG("path", {
        d: "M25 0 H0 V25",
        fill: "none",
        stroke: "#252d37"
    }));

    defs.append(pattern);
    svg.append(defs);

    svg.append(createSVG("rect", {
        width: layout.width,
        height: layout.height,
        fill: "url(#railwayGrid)"
    }));

    // BLOCKS

    for (const block of layout.blocks || []) {

        const track = createTrack(block.points);

        const first = block.points[0];
        const last = block.points[block.points.length - 1];

        const x = (first[0] + last[0]) / 2;
        const y = (first[1] + last[1]) / 2;

        const label = createText(x, y + 28, block.id, 12);
        const trains = createSVG("g");

        svg.append(track, label, trains);

        state.blocks.set(block.id, {
            track,
            label,
            trains,
            x,
            y,
            trainSignature: ""
        });
    }

    // SWITCHES

    for (const sw of layout.switches || []) {

        const straight = createTrack(sw.straight);
        const diverging = createTrack(sw.diverging);

        const group = createSVG("g", {
            class: "railway-map-switch",
            transform: `translate(${sw.x} ${sw.y})`,
            role: "button",
            "aria-label": sw.id
        });

        const hitbox = createSVG("circle", {
            r: 28,
            fill: "transparent"
        });

        const marker = createSVG("circle", {
            r: 14,
            fill: "#202630",
            stroke: COLORS.free,
            "stroke-width": 2
        });

        const symbol = createText(0, 5, "V", 14);
        const label = createText(0, -30, sw.id, 14);
        const status = createText(0, 40, "Okänd", 12);

        const title = createSVG("title", {}, sw.id);

        group.append(
            hitbox,
            marker,
            symbol,
            label,
            status,
            title
        );

        const switchState = {
            straight,
            diverging,
            group,
            marker,
            symbol,
            status,
            title,
            available: false
        };

        bindClick(group, () => {
            if (
                switchState.available &&
                typeof state.onSwitchClick === "function"
            ) {
                state.onSwitchClick(sw.id);
            }
        });

        state.switches.set(sw.id, switchState);

        svg.append(straight, diverging, group);
    }

    // SIGNALS

    for (const signal of layout.signals || []) {

        const group = createSVG("g", {
            class: "railway-map-signal",
            transform: `translate(${signal.x} ${signal.y})`,
            role: "button",
            "aria-label": signal.id
        });

        const direction =
            signal.direction === "left" ? -1 : 1;

        const pole = createSVG("line", {
            x1: 0,
            y1: 0,
            x2: 0,
            y2: -25,
            stroke: "#89939f",
            "stroke-width": 2
        });

        const housing = createSVG("rect", {
            x: -14,
            y: -65,
            width: 28,
            height: 40,
            rx: 4,
            fill: "#303944",
            stroke: "#66717e",
            "stroke-width": 1.5
        });

        const lamp = createSVG("circle", {
            cx: 0,
            cy: -45,
            r: 8,
            fill: "#555b64"
        });

        const arrow = createSVG("polygon", {
            points: `
                ${direction * 20},-50
                ${direction * 30},-45
                ${direction * 20},-40
            `,
            fill: "#aeb6c1"
        });

        const label = createText(0, -78, signal.id);

        const title = createSVG(
            "title", {}, "Okänd signalbild"
        );

        group.append(
            pole,
            housing,
            lamp,
            arrow,
            label,
            title
        );

        const signalState = {
            group,
            housing,
            lamp,
            title,
            available: false
        };

        bindClick(group, () => {
            if (
                state.enabled &&
                signalState.available &&
                typeof state.onClick === "function"
            ) {
                state.onClick(signal.id);
            }
        });

        state.signals.set(signal.id, signalState);

        svg.append(group);
    }

    container.append(svg);

    const note = document.createElement("div");
    note.className = "railway-note";

    container.append(note);

    state.note = note;

    return state;
}

// TRAIN INFORMATION

function updateTrains(block, data) {

    const trains = data?.Occupied === true
        ? trainInfo(data)
        : [];

    const signature = JSON.stringify(trains);

    if (block.trainSignature === signature) {
        return;
    }

    block.trainSignature = signature;
    block.trains.replaceChildren();

    trains.forEach((train, index) => {

        const x = block.x;
        const y = block.y + 65 + index * 38;

        const background = createSVG("rect", {
            x: x - 65,
            y: y - 18,
            width: 130,
            height: 24,
            rx: 3,
            fill: "#50282d",
            stroke: COLORS.occupied
        });

        const number = createText(
            x,
            y,
            train.TrainNumber || "Okänt",
            14
        );

        const destination = createText(
            x,
            y + 18,
            train.Destination || "",
            11
        );

        block.trains.append(
            background,
            number,
            destination
        );
    });
}

// UPDATE BLOCKS

function updateBlocks(state, blocks, valid) {

    for (const [id, block] of state.blocks) {

        const data = valid ? blocks[id] : null;

        let color = COLORS.unknown;

        if (data) {
            color = data.Occupied === true
                ? COLORS.occupied
                : data.RouteID
                    ? COLORS.reserved
                    : COLORS.free;
        }

        setAttribute(block.track, "stroke", color);

        setText(
            block.label,
            id + (data ? "" : " · okänd")
        );

        updateTrains(block, data);
    }
}

// UPDATE SIGNALS

function updateSignals(state, signals, start, end, valid) {

    for (const [id, signal] of state.signals) {

        const data = valid ? signals[id] : null;
        const selected = id === start || id === end;

        let color = "#555b64";

        if (data?.Aspect === "Stop") {
            color = COLORS.occupied;
        } else if (data?.Aspect?.startsWith("Kor")) {
            color = COLORS.reserved;
        }

        signal.available = !!data;

        setAttribute(signal.lamp, "fill", color);

        setAttribute(
            signal.housing,
            "stroke",
            selected ? COLORS.selected : "#66717e"
        );

        setAttribute(
            signal.housing,
            "stroke-width",
            selected ? 3 : 1.5
        );

        setAttribute(
            signal.group,
            "opacity",
            data ? 1 : 0.5
        );

        setText(
            signal.title,
            data?.Aspect || "Okänd signalbild"
        );

        const clickable = !!data && state.enabled;

        signal.group.style.cursor =
            clickable ? "pointer" : "default";

        setAttribute(
            signal.group,
            "tabindex",
            clickable ? 0 : -1
        );

        setAttribute(
            signal.group,
            "aria-disabled",
            !clickable
        );
    }
}

// UPDATE SWITCHES

function updateSwitches(state, switches, selected, valid) {

    for (const [id, sw] of state.switches) {

        const data = valid ? switches[id] : null;

        const available =
            !!data && typeof data.Position === "boolean";

        const position = data?.Position === true;

        const occupied = data?.Occupied === true;

        const locked =
            data?.Locked === true || !!data?.RouteID;

        const local = data?.LocalControl === true;

        let color = COLORS.unknown;
        let status = "Okänd";
        let symbol = "?";

        if (available) {

            color = COLORS.free;
            status = position ? "Sidoläge" : "Rakläge";
            symbol = "V";

            if (local) {
                color = COLORS.local;
                status += " · Lokal";
                symbol = "M";
            }

            if (locked) {
                color = COLORS.reserved;
                status += " · Låst";
                symbol = "L";
            }

            if (occupied) {
                color = COLORS.occupied;
                status += " · Belagd";
                symbol = "!";
            }
        }

        setAttribute(
            sw.straight,
            "stroke",
            occupied
                ? COLORS.occupied
                : available && !position
                    ? color
                    : COLORS.unknown
        );

        setAttribute(
            sw.diverging,
            "stroke",
            occupied
                ? COLORS.occupied
                : available && position
                    ? color
                    : COLORS.unknown
        );

        setAttribute(
            sw.straight,
            "stroke-width",
            available && !position ? 9 : 5
        );

        setAttribute(
            sw.diverging,
            "stroke-width",
            available && position ? 9 : 5
        );

        setAttribute(
            sw.marker,
            "stroke",
            selected === id ? COLORS.selected : color
        );

        setAttribute(
            sw.marker,
            "stroke-width",
            selected === id ? 4 : 2
        );

        setText(sw.symbol, symbol);
        setText(sw.status, status);
        setText(sw.title, `${id}: ${status}`);

        sw.available = available;

        sw.group.style.cursor =
            available ? "pointer" : "default";

        setAttribute(
            sw.group,
            "tabindex",
            available ? 0 : -1
        );

        setAttribute(
            sw.group,
            "aria-disabled",
            !available
        );
    }
}

// MAIN RENDER

export function renderRailwayMap(
    container,
    section,
    signals,
    blocks,
    start,
    end,
    onClick,
    valid,
    enabled,
    switches = {},
    selectedSwitch = "",
    onSwitchClick = null
) {

    let state = mapCache.get(container);

    if (!state || state.section !== section) {
        state = createMap(container, section);
    }

    state.onClick = onClick;
    state.onSwitchClick = onSwitchClick;
    state.enabled = !!enabled && !!valid;

    updateBlocks(state, blocks || {}, valid);

    updateSignals(
        state,
        signals || {},
        start,
        end,
        valid
    );

    updateSwitches(
        state,
        switches || {},
        selectedSwitch,
        valid
    );

    if (state.note) {
        setText(
            state.note,
            valid
                ? "Klicka på en signal för tågväg eller en växel för manövrering."
                : "Ingen aktuell data – spårplanen är inte aktiv."
        );
    }
}