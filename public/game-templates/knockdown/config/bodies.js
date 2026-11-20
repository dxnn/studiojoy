// The levels, in the order they are played. Each is a world: everything in
// it when the level starts — what it is, where its middle is, how big it is
// and, for the square ones, how far it is turned, in degrees — and where the
// shots are fired from. The world is 960 across and 600 down, and down is down.
//   box    — a crate. It falls, stacks and gets knocked about. size: [wide, tall]
//   block  — stone. It never moves: the ground, a ledge, a wall. size: [wide, tall]
//   ball   — round, and it rolls. size: how far from its middle to its edge
//   target — what the player has to knock down. Round, like a ball.
// Knock every target down and the next level starts; the last one ends the
// run. Build them in the studio's world editor rather than typing numbers:
// drag a thing to move it, drag its corner to size it.
const LEVELS = [
  {
    sling: [150, 440],
    bodies: [
      { kind: "block", at: [480, 580], size: [960, 40], angle: 0 },
      { kind: "block", at: [720, 530], size: [240, 60], angle: 0 },
      { kind: "box", at: [650, 480], size: [40, 40], angle: 0 },
      { kind: "box", at: [790, 480], size: [40, 40], angle: 0 },
      { kind: "box", at: [720, 450], size: [200, 20], angle: 0 },
      { kind: "target", at: [720, 422], size: 18 },
      { kind: "box", at: [650, 420], size: [40, 40], angle: 0 },
      { kind: "box", at: [790, 420], size: [40, 40], angle: 0 },
      { kind: "box", at: [720, 390], size: [200, 20], angle: 0 },
      { kind: "target", at: [720, 362], size: 18 },
      { kind: "ball", at: [540, 544], size: 16 },
    ],
  },
  {
    sling: [150, 440],
    bodies: [
      { kind: "block", at: [480, 580], size: [960, 40], angle: 0 },
      { kind: "block", at: [560, 470], size: [40, 180], angle: 0 },
      { kind: "target", at: [560, 362], size: 18 },
      { kind: "block", at: [780, 520], size: [200, 80], angle: 0 },
      { kind: "box", at: [730, 460], size: [40, 40], angle: 0 },
      { kind: "box", at: [830, 460], size: [40, 40], angle: 0 },
      { kind: "box", at: [780, 430], size: [140, 20], angle: 0 },
      { kind: "target", at: [780, 402], size: 18 },
      { kind: "box", at: [730, 400], size: [40, 40], angle: 0 },
      { kind: "box", at: [830, 400], size: [40, 40], angle: 0 },
      { kind: "box", at: [780, 370], size: [140, 20], angle: 0 },
      { kind: "target", at: [780, 342], size: 18 },
    ],
  },
];
