// Example layout: IDs must match Firebase. Coordinates are SVG units.
export const railwayLayouts = {
    SJ: {
        width: 1700, height: 400,
        blocks: Array.from({length: 6}, (_, i) => ({
            id: `Block${i+1}`, points: [[100+i*250,200],[350+i*250,200]]
        })),
        signals: Array.from({length: 6}, (_, i) => ({
            id: `SJ_00${i+1}`, x:100+i*250, y:200, direction:'right'
        }))
    }
};
