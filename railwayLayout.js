
export const railwayLayouts = {};

const cache = new Map();

const SETTINGS = {
    spacing: 250,
    trackSpacing: 200,
    marginX: 150,
    marginY: 200,

    // Maximal skillnad i sidled för samma spår.
    // Anges i Roblox-studs.
    trackTolerance: 8
};

const entries = data => Object.entries(data || {})
    .sort(([a], [b]) => a.localeCompare(b));

const hasPosition = object =>
    Number.isFinite(object?.X) &&
    Number.isFinite(object?.Z);

function topologySignature(signals, blocks, switches) {
    return JSON.stringify([
        entries(signals).map(([id, s]) => [
            id, s.NextSignal, s.AlternativeSignal,
            s.Block, s.Switch, s.X, s.Z
        ]),
        entries(blocks).map(([id, b]) => [id, b.X, b.Z]),
        entries(switches).map(([id, s]) => [
            id, s.Block, s.X, s.Z
        ])
    ]);
}

// GEOGRAPHICAL DIRECTION

function getAxis(signals) {
    let x = 0, z = 0;

    for (const [, signal] of entries(signals)) {
        const next = signals[signal.NextSignal];

        if (!hasPosition(signal) || !hasPosition(next))
            continue;

        const dx = next.X - signal.X;
        const dz = next.Z - signal.Z;
        const length = Math.hypot(dx, dz);

        if (!length) continue;

        const sign = Math.abs(dx) >= Math.abs(dz)
            ? Math.sign(dx) : Math.sign(dz);

        x += dx / length * sign;
        z += dz / length * sign;
    }

    const length = Math.hypot(x, z);

    return length
        ? { x: x / length, z: z / length }
        : { x: 1, z: 0 };
}

function project(object, axis) {
    if (!hasPosition(object)) return null;

    return {
        along: object.X * axis.x + object.Z * axis.z,
        across: -object.X * axis.z + object.Z * axis.x
    };
}

// GENERATE LAYOUT

function generateLayout(section, signals, blocks, switches) {
    const layout = {
        name: section,
        width: 1200,
        height: 650,
        labels: [],
        blocks: [],
        signals: [],
        switches: [],
        warnings: []
    };

    const ids = Object.keys(signals).sort();

    if (!ids.length) return layout;

    const axis = getAxis(signals);
    const projections = new Map();
    const positions = new Map();
    const directions = new Map();

    const drawnBlocks = new Set();
    const drawnSwitches = new Set();

    const blockSignals = new Map();
    const incoming = new Map();
    const lanes = [];

    // REGISTER TOPOLOGY

    for (const id of ids) {
        const signal = signals[id];

        // Blockets mittpunkt används i sidled när
        // den finns. Signalens position används i längdled.

        const p = project(signal, axis);
        const block = project(blocks[signal.Block], axis);

        if (p && block) p.trackAcross = block.across;
        else if (p) p.trackAcross = p.across;

        projections.set(id, p);
        incoming.set(id, []);

        if (signal.Block && blocks[signal.Block]) {
            if (!blockSignals.has(signal.Block))
                blockSignals.set(signal.Block, []);

            blockSignals.get(signal.Block).push(id);
        }
    }

    for (const id of ids) {
        const signal = signals[id];

        for (const next of [
            signal.NextSignal,
            signal.AlternativeSignal
        ]) {
            if (incoming.has(next))
                incoming.get(next).push(id);
        }
    }

    // SIGNAL DIRECTIONS

    for (const id of ids) {
        const signal = signals[id];
        const p = projections.get(id);

        const next = projections.get(signal.NextSignal)
            || projections.get(signal.AlternativeSignal);

        let direction = 0;

        if (p && next)
            direction = Math.sign(next.along - p.along);

        if (!direction && p) {
            for (const previousID of incoming.get(id)) {
                const previous = projections.get(previousID);

                if (previous) {
                    direction = Math.sign(
                        p.along - previous.along
                    );

                    if (direction) break;
                }
            }
        }

        // Reservlösning för signaler utan NextSignal.
        if (!direction && p) {
            const block = project(blocks[signal.Block], axis);

            if (block)
                direction = Math.sign(block.along - p.along);
        }

        directions.set(id, direction || 1);
    }

    // TRACK LANES

    function createLane(across) {
        const lane = {
            across,
            signals: []
        };

        lanes.push(lane);
        return lane;
    }

    function findLane(across) {
        let nearest = null;
        let distance = Infinity;

        for (const lane of lanes) {
            const difference = Math.abs(lane.across - across);

            if (difference < distance) {
                nearest = lane;
                distance = difference;
            }
        }

        return distance <= SETTINGS.trackTolerance
            ? nearest : null;
    }

    const signalLanes = new Map();

    const ordered = [...ids].sort((a, b) => {
        const pa = projections.get(a);
        const pb = projections.get(b);

        return (pa?.along ?? Infinity) -
            (pb?.along ?? Infinity) ||
            a.localeCompare(b);
    });

    for (const id of ordered) {
        if (signalLanes.has(id)) continue;

        const signal = signals[id];
        const p = projections.get(id);

        // Signaler med gemensamt block ska ligga
        // på samma fysiska spårrad.

        const shared = blockSignals.get(signal.Block) || [];

        let lane = shared
            .map(other => signalLanes.get(other))
            .find(Boolean);

        if (!lane && p)
            lane = findLane(p.trackAcross);

        if (!lane) {
            lane = createLane(
                p?.trackAcross ??
                ((lanes.at(-1)?.across || 0) +
                    SETTINGS.trackTolerance * 2)
            );
        }

        function assign(signalID) {
            if (signalLanes.has(signalID)) return;

            signalLanes.set(signalID, lane);
            lane.signals.push(signalID);
        }

        assign(id);

        for (const other of shared)
            assign(other);
    }

    lanes.sort((a, b) => a.across - b.across);

    // LONGITUDINAL POSITIONS

    const coordinates = ordered
        .map(id => projections.get(id)?.along)
        .filter(Number.isFinite)
        .sort((a, b) => a - b);

    const gaps = [];

    for (let i = 1; i < coordinates.length; i++) {
        const gap = coordinates[i] - coordinates[i - 1];

        if (gap > 1) gaps.push(gap);
    }

    gaps.sort((a, b) => a - b);

    const typicalGap = gaps.length
        ? gaps[Math.floor(gaps.length / 2)]
        : 100;

    const columnTolerance = Math.max(1, typicalGap * 0.45);
    const columns = [];

    for (const coordinate of coordinates) {
        const previous = columns.at(-1);

        if (previous === undefined ||
            coordinate - previous > columnTolerance) {

            columns.push(coordinate);
        }
    }

    function getColumn(along) {
        let best = 0;
        let distance = Infinity;

        for (let i = 0; i < columns.length; i++) {
            const difference = Math.abs(columns[i] - along);

            if (difference < distance) {
                best = i;
                distance = difference;
            }
        }

        return best;
    }

    // PLACE SIGNALS

    for (let laneIndex = 0; laneIndex < lanes.length; laneIndex++) {
        const lane = lanes[laneIndex];

        lane.signals.sort((a, b) =>
            (projections.get(a)?.along ?? Infinity) -
            (projections.get(b)?.along ?? Infinity) ||
            a.localeCompare(b)
        );

        const usedPositions = new Set();

        for (const id of lane.signals) {
            const p = projections.get(id);
            const direction = directions.get(id);

            const column = p
                ? getColumn(p.along)
                : columns.length + lane.signals.indexOf(id);

            let x = SETTINGS.marginX +
                column * SETTINGS.spacing;

            const y = SETTINGS.marginY +
                laneIndex * SETTINGS.trackSpacing;

            // Motriktade signaler får dela position.
            // Signaler åt samma håll får inte överlappa.

            while (usedPositions.has(`${x}:${direction}`))
                x += 65;

            usedPositions.add(`${x}:${direction}`);

            positions.set(id, { x, y, direction });

            layout.signals.push({
                id, x, y,
                direction: direction === -1
                    ? "left" : "right"
            });
        }
    }


        // ALIGN OPPOSITE SIGNALS

    const pairedSignals = new Set();
    const matches = [];

    function getPreviousBlocks(id) {
        return (incoming.get(id) || [])
            .filter(previousID =>
                directions.get(previousID) === directions.get(id)
            )
            .map(previousID => signals[previousID].Block)
            .filter(Boolean);
    }

    for (const rightID of ids) {
        const right = positions.get(rightID);

        if (right.direction !== 1) continue;

        const rightBlock = signals[rightID].Block;
        const rightPrevious = getPreviousBlocks(rightID);

        for (const leftID of ids) {
            const left = positions.get(leftID);

            if (left.direction !== -1) continue;

            // Matcha endast signaler på samma spår.
            if (left.y !== right.y) continue;

            const leftBlock = signals[leftID].Block;
            const leftPrevious = getPreviousBlocks(leftID);

            let score = 0;

            if (rightBlock &&
                leftPrevious.includes(rightBlock)) {
                score++;
            }

            if (leftBlock &&
                rightPrevious.includes(leftBlock)) {
                score++;
            }

            if (!score) continue;

            const rp = projections.get(rightID);
            const lp = projections.get(leftID);

            const distance = rp && lp
                ? Math.abs(rp.along - lp.along)
                : Infinity;

            matches.push({
                rightID,
                leftID,
                score,
                distance
            });
        }
    }

    matches.sort((a, b) =>
        b.score - a.score ||
        a.distance - b.distance
    );

    for (const match of matches) {
        const { rightID, leftID } = match;

        if (pairedSignals.has(rightID) ||
            pairedSignals.has(leftID)) continue;

        const right = positions.get(rightID);
        const left = positions.get(leftID);

        left.x = right.x;

        pairedSignals.add(rightID);
        pairedSignals.add(leftID);
    }

    // UPDATE FINAL SIGNAL POSITIONS

    for (const signal of layout.signals) {
        const position = positions.get(signal.id);

        signal.x = position.x;
        signal.y = position.y;
    }

    // TRACK HELPERS

    function addBlock(id, points) {
        if (!id || !blocks[id] || drawnBlocks.has(id))
            return;

        drawnBlocks.add(id);
        layout.blocks.push({ id, points });
    }

    function connection(from, to) {
        if (from.y === to.y) {
            return [
                [from.x, from.y],
                [to.x, to.y]
            ];
        }

        const middle = (from.x + to.x) / 2;
        const direction = to.x < from.x ? -1 : 1;

        const bend = Math.min(
            35, Math.abs(to.x - from.x) / 2
        );

        return [
            [from.x, from.y],
            [middle - bend * direction, from.y],
            [middle + bend * direction, to.y],
            [to.x, to.y]
        ];
    }

    // GENERATE SWITCHES FIRST

    for (const id of ids) {
        const signal = signals[id];

        const switchID = signal.Switch;
        const sw = switches[switchID];

        const from = positions.get(id);
        const next = positions.get(signal.NextSignal);
        const alternative = positions.get(
            signal.AlternativeSignal
        );

        if (!sw || !next || !alternative ||
            drawnSwitches.has(switchID)) continue;

        const direction = next.x < from.x ? -1 : 1;

        const junction = {
            x: from.x + direction * Math.min(
                100, Math.abs(next.x - from.x) / 2
            ),
            y: from.y
        };

        addBlock(signal.Block, [
            [from.x, from.y],
            [junction.x, junction.y]
        ]);

        layout.switches.push({
            id: switchID,
            block: sw.Block,
            x: junction.x,
            y: junction.y,
            straight: connection(junction, next),
            diverging: connection(junction, alternative)
        });

        drawnSwitches.add(switchID);

        if (sw.Block) drawnBlocks.add(sw.Block);
    }

    // GENERATE SHARED BLOCKS

    for (const [blockID, owners] of blockSignals) {
        if (drawnBlocks.has(blockID)) continue;

        const candidates = owners
            .map(id => positions.get(id))
            .filter(Boolean);

        const right = candidates
            .filter(p => p.direction === 1)
            .sort((a, b) => a.x - b.x)[0];

        const left = candidates
            .filter(p => p.direction === -1)
            .sort((a, b) => b.x - a.x)[0];

        // Ett gemensamt block mellan två
        // motriktade signaler ritas endast en gång.

        if (right && left &&
            right.y === left.y &&
            right.x < left.x) {

            addBlock(blockID, connection(right, left));
            continue;
        }

        // Använd signalernas topologiska kopplingar.

        let drawn = false;

        for (const id of owners) {
            const signal = signals[id];
            const from = positions.get(id);
            const next = positions.get(signal.NextSignal);

            if (next && !signal.AlternativeSignal) {
                addBlock(blockID, connection(from, next));
                drawn = true;
                break;
            }
        }

        if (drawn) continue;

        // Slut på spåret eller området.

        const id = owners.find(id =>
            !signals[id].NextSignal &&
            !signals[id].AlternativeSignal
        );

        if (id) {
            const from = positions.get(id);

            addBlock(blockID, [
                [from.x, from.y],
                [
                    from.x +
                    from.direction * SETTINGS.spacing,
                    from.y
                ]
            ]);
        }
    }

    // UNCONNECTED OBJECTS

    for (const id of Object.keys(blocks)) {
        if (!drawnBlocks.has(id))
            layout.warnings.push(
                `Block saknar ritbar koppling: ${id}`
            );
    }

    for (const id of Object.keys(switches)) {
        if (!drawnSwitches.has(id))
            layout.warnings.push(
                `Växel saknar ritbar koppling: ${id}`
            );
    }

    // MAP DIMENSIONS

    const points = [
        ...layout.signals.map(s => [s.x, s.y]),
        ...layout.blocks.flatMap(b => b.points),
        ...layout.switches.flatMap(s => [
            ...s.straight, ...s.diverging
        ])
    ];

    const minX = Math.min(...points.map(p => p[0]));
    const offset = Math.max(0, 100 - minX);

    if (offset) {
        for (const signal of layout.signals)
            signal.x += offset;

        for (const block of layout.blocks)
            for (const point of block.points)
                point[0] += offset;

        for (const sw of layout.switches) {
            sw.x += offset;

            for (const point of [
                ...sw.straight, ...sw.diverging
            ]) {
                point[0] += offset;
            }
        }
    }

    layout.width = Math.max(
        1000,
        Math.max(...points.map(p => p[0])) +
        offset + SETTINGS.marginX
    );

    layout.height = Math.max(
        450,
        Math.max(...points.map(p => p[1])) +
        SETTINGS.marginY
    );

    layout.labels.push({
        text: section === "ALL"
            ? "Hela spårnätet" : section,
        x: layout.width / 2,
        y: 65
    });

    return layout;
}

// PUBLIC FUNCTION

export function getRailwayLayout(
    section,
    signals = {},
    blocks = {},
    switches = {}
) {
    const signature = topologySignature(
        signals, blocks, switches
    );

    const previous = cache.get(section);

    if (previous?.signature === signature)
        return previous.layout;

    const layout = generateLayout(
        section, signals, blocks, switches
    );

    cache.set(section, { signature, layout });
    railwayLayouts[section] = layout;

    if (layout.warnings.length)
        console.warn(
            "[RailwayLayout]", section, layout.warnings
        );

    return layout;
}
