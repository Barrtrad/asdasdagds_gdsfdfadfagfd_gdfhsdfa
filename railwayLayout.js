export const railwayLayouts = {
    SJ: {
        width: 1700,
        height: 650,

        blocks: [
            {
                id: "Block1",
                points: [[100,200],[350,200]]
            },
            {
                id: "Block2",
                points: [[350,200],[600,200]]
            },
            {
                id: "Block3",
                points: [[600,200],[850,200]]
            },
            {
                id: "Block4",
                points: [[850,200],[1000,200]]
            },
            {
                id: "Block5",
                points: [[1150,200],[1400,200]]
            },
            {
                id: "Block6",
                points: [[1400,200],[1650,200]]
            },
            {
                id: "Block7",
                points: [[1150,400],[1400,400]]
            },
            {
                id: "Block8",
                points: [[1400,400],[1650,400]]
            }
        ],

        signals: [
            {id:"SJ_001",x:100,y:200,direction:"right"},
            {id:"SJ_002",x:350,y:200,direction:"right"},
            {id:"SJ_003",x:600,y:200,direction:"right"},
            {id:"SJ_004",x:850,y:200,direction:"right"},
            {id:"SJ_005",x:1150,y:200,direction:"right"},
            {id:"SJ_006",x:1400,y:200,direction:"right"},
            {id:"SJ_007",x:1150,y:400,direction:"right"},
            {id:"SJ_008",x:1400,y:400,direction:"right"}
        ],

        switches: [
            {
                id: "Switch1",
                block: "SwitchBlock_001",

                x: 1000,
                y: 200,

                straight: [
                    [1000,200],
                    [1150,200]
                ],

                diverging: [
                    [1000,200],
                    [1100,400],
                    [1150,400]
                ]
            }
        ]
    }
};