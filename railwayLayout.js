// ==========================================
// AUTOMATIC RAILWAY LAYOUT
// PROJECT SJ
// ==========================================

export const railwayLayouts = {};

const cache = new Map();

const SETTINGS = {
    spacing: 250,
    trackSpacing: 200,
    marginX: 150,
    marginY: 200,
    switchLength: 150
};

function entries(data) {
    return Object.entries(data || {})
        .sort(([a], [b]) => a.localeCompare(b));
}

function topologySignature(signals, blocks, switches) {
    return JSON.stringify([
        entries(signals).map(([id, s]) => [
            id,
            s.NextSignal,
            s.AlternativeSignal,
            s.Block,
            s.Switch,
            s.X,
            s.Z
        ]),

        entries(blocks).map(([id, b]) => [
            id,
            b.X,
            b.Z
        ]),

        entries(switches).map(([id, s]) => [
            id,
            s.Block,
            s.X,
            s.Z
        ])
    ]);
}

function hasPosition(object) {
    return Number.isFinite(object?.X) &&
        Number.isFinite(object?.Z);
}

// ==========================================
// GEOGRAPHICAL DIRECTION
// ==========================================

function getAxis(signals) {
    let x = 0;
    let z = 0;

    for (const [, signal] of entries(signals)) {
        const next = signals[signal.NextSignal];

        if (!hasPosition(signal) || !hasPosition(next)) {
            continue;
        }

        const dx = next.X - signal.X;
        const dz = next.Z - signal.Z;

        const length = Math.hypot(dx, dz);

        if (length === 0) continue;

        // Håll samma geografiska orientering
        // även vid motriktade signaler.

        const sign = Math.abs(dx) >= Math.abs(dz)
            ? Math.sign(dx)
            : Math.sign(dz);

        x += dx / length * sign;
        z += dz / length * sign;
    }

    const length = Math.hypot(x, z);

    return length > 0
        ? { x: x / length, z: z / length }
        : { x: 1, z: 0 };
}

function project(object, axis) {
    if (!hasPosition(object)) {
        return { along: 0, across: 0 };
    }

    return {
        along: object.X * axis.x + object.Z * axis.z,
        across: -object.X * axis.z + object.Z * axis.x
    };
}

// ==========================================
// GENERATE LAYOUT
// ==========================================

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

    if (!ids.length) {
        return layout;
    }

    const axis = getAxis(signals);

    const positions = new Map();
    const incoming = new Map();
    const drawnBlocks = new Set();
    const drawnSwitches = new Set();

    const projections = new Map(
        ids.map(id => [id, project(signals[id], axis)])
    );

    for (const id of ids) {
        incoming.set(id, 0);
    }

    // ======================================
    // REGISTER CONNECTIONS
    // ======================================

    for (const id of ids) {
        const signal = signals[id];

        for (const next of [
            signal.NextSignal,
            signal.AlternativeSignal
        ]) {
            if (incoming.has(next)) {
                incoming.set(next, incoming.get(next) + 1);
            }
        }
    }

    function sortGeographically(a, b) {
        return projections.get(a).along -
            projections.get(b).along ||
            a.localeCompare(b);
    }

    const roots = ids
        .filter(id => incoming.get(id) === 0)
        .sort(sortGeographically);

    let nextLane = 0;

    function direction(id, nextID) {
        const current = projections.get(id);
        const next = projections.get(nextID);

        if (!current || !next) return 1;

        return next.along < current.along ? -1 : 1;
    }

    // ======================================
    // PLACE SIGNALS
    // ======================================

    function walk(id, column, lane, travelDirection = 1) {

        if (!signals[id] || positions.has(id)) {
            return;
        }

        const signal = signals[id];

        positions.set(id, {
            column,
            lane,
            direction: travelDirection
        });

        const next = signal.NextSignal;
        const alternative = signal.AlternativeSignal;

        if (signals[next]) {

            const dir = direction(id, next);

            positions.get(id).direction = dir;

            walk(
                next,
                column + dir,
                lane,
                dir
            );
        }

        if (signals[alternative] && !positions.has(alternative)) {

            const dir = direction(id, alternative);

            const currentAcross =
                projections.get(id).across;

            const alternativeAcross =
                projections.get(alternative).across;

            let branchLane;

            if (alternativeAcross < currentAcross) {

                branchLane = Math.min(
                    ...Array.from(positions.values())
                        .map(p => p.lane)
                ) - 1;

            } else {

                branchLane = Math.max(
                    ...Array.from(positions.values())
                        .map(p => p.lane)
                ) + 1;

            }

            walk(
                alternative,
                column + dir,
                branchLane,
                dir
            );
        }
    }

    for (const id of [...roots, ...ids.sort(sortGeographically)]) {

        if (positions.has(id)) continue;

        nextLane = positions.size
            ? Math.max(
                ...Array.from(positions.values())
                    .map(p => p.lane)
            ) + 1
            : 0;

        walk(id, 0, nextLane);
    }

    // ======================================
    // NORMALIZE POSITIONS
    // ======================================

    const allPositions = Array.from(positions.values());

    const minColumn = Math.min(
        ...allPositions.map(p => p.column)
    );

    const minLane = Math.min(
        ...allPositions.map(p => p.lane)
    );

    for (const [id, position] of positions) {

        position.x = SETTINGS.marginX +
            (position.column - minColumn) *
            SETTINGS.spacing;

        position.y = SETTINGS.marginY +
            (position.lane - minLane) *
            SETTINGS.trackSpacing;

        layout.signals.push({
            id,
            x: position.x,
            y: position.y,
            direction: position.direction === -1
                ? "left"
                : "right"
        });
    }

    // ======================================
    // TRACK HELPERS
    // ======================================

    function addBlock(id, points) {

        if (!id || !blocks[id] || drawnBlocks.has(id)) {
            return;
        }

        drawnBlocks.add(id);

        layout.blocks.push({
            id,
            points
        });
    }

    function connection(from, to) {

        if (from.y === to.y) {
            return [
                [from.x, from.y],
                [to.x, to.y]
            ];
        }

        const middle = (from.x + to.x) / 2;

        return [
            [from.x, from.y],
            [middle - 35, from.y],
            [middle + 35, to.y],
            [to.x, to.y]
        ];
    }

    // ======================================
    // GENERATE TRACKS AND SWITCHES
    // ======================================

    for (const id of ids) {

        const signal = signals[id];
        const from = positions.get(id);

        const next = positions.get(signal.NextSignal);

        const alternative =
            positions.get(signal.AlternativeSignal);

        const switchID = signal.Switch;

        const sw = switches[switchID];

        if (switchID && sw && next && alternative) {

            const dir = next.x < from.x ? -1 : 1;

            const junction = {
                x: from.x + dir * (
                    SETTINGS.spacing -
                    SETTINGS.switchLength
                ),
                y: from.y
            };

            addBlock(signal.Block, [
                [from.x, from.y],
                [junction.x, junction.y]
            ]);

            if (!drawnSwitches.has(switchID)) {

                drawnSwitches.add(switchID);

                layout.switches.push({
                    id: switchID,
                    block: sw.Block,

                    x: junction.x,
                    y: junction.y,

                    straight: connection(junction, next),

                    diverging: connection(
                        junction,
                        alternative
                    )
                });

                if (sw.Block) {
                    drawnBlocks.add(sw.Block);
                }
            }

        } else if (next && !signal.AlternativeSignal) {

            addBlock(
                signal.Block,
                connection(from, next)
            );

        } else if (!next && !signal.AlternativeSignal) {

            // Slut på området eller spårnätet.

            addBlock(signal.Block, [
                [from.x, from.y],
                [
                    from.x +
                    from.direction * SETTINGS.spacing,
                    from.y
                ]
            ]);

        } else {

            layout.warnings.push(
                `Ofullständig spårförbindelse: ${id}`
            );
        }
    }

    // ======================================
    // UNCONNECTED OBJECTS
    // ======================================

    // Rita inte påhittade förbindelser för block
    // eller växlar som saknar topologisk koppling.

    for (const id of Object.keys(blocks)) {
        if (!drawnBlocks.has(id)) {
            layout.warnings.push(
                `Block saknar ritbar koppling: ${id}`
            );
        }
    }

    for (const id of Object.keys(switches)) {
        if (!drawnSwitches.has(id)) {
            layout.warnings.push(
                `Växel saknar ritbar koppling: ${id}`
            );
        }
    }

    // ======================================
    // MAP DIMENSIONS
    // ======================================

    const points = [
        ...layout.signals.map(s => [s.x, s.y]),

        ...layout.blocks.flatMap(b => b.points),

        ...layout.switches.flatMap(s => [
            ...s.straight,
            ...s.diverging
        ])
    ];

    const minX = Math.min(...points.map(p => p[0]));

    if (minX < 100) {

        const offset = 100 - minX;

        for (const signal of layout.signals) {
            signal.x += offset;
        }

        for (const block of layout.blocks) {
            for (const point of block.points) {
                point[0] += offset;
            }
        }

        for (const sw of layout.switches) {

            sw.x += offset;

            for (const point of sw.straight) {
                point[0] += offset;
            }

            for (const point of sw.diverging) {
                point[0] += offset;
            }
        }
    }

    const maxX = Math.max(
        ...layout.signals.map(s => s.x),
        ...layout.blocks.flatMap(b => b.points.map(p => p[0])),
        ...layout.switches.flatMap(s => [
            ...s.straight.map(p => p[0]),
            ...s.diverging.map(p => p[0])
        ])
    );

    const maxY = Math.max(
        ...layout.signals.map(s => s.y)
    );

    layout.width = Math.max(1000, maxX + 150);
    layout.height = Math.max(450, maxY + 200);

    layout.labels.push({
        text: section,
        x: layout.width / 2,
        y: 65
    });

    return layout;
}

// ==========================================
// PUBLIC FUNCTION
// ==========================================

export function getRailwayLayout(
    section,
    signals = {},
    blocks = {},
    switches = {}
) {

    const signature = topologySignature(
        signals,
        blocks,
        switches
    );

    const previous = cache.get(section);

    if (previous?.signature === signature) {
        return previous.layout;
    }

    const layout = generateLayout(
        section,
        signals,
        blocks,
        switches
    );

    cache.set(section, {
        signature,
        layout
    });

    railwayLayouts[section] = layout;

    if (layout.warnings.length) {
        console.warn(
            "[RailwayLayout]",
            section,
            layout.warnings
        );
    }

    return layout;
}