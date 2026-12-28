// The levels, in the order they are played, each from above: one character
// a square, the top row the far end. What each character is, is in SQUARES,
// below. Paint them in the studio's level editor rather than typing: pick
// what a square is, then click or drag.
const LEVELS = [
  [
    "##########",
    "#........#",
    "#........#",
    "#...S....#",
    "#........#",
    "#........#",
    "##########",
  ],
];

// Every kind of square this game has: the character it is painted as, what
// it is called, its colour, and whether things bump into it like a wall
// (solid). `only` is how many of it a level has, when that is fixed — one
// start, a pair of doors. What a kind does is the game's own code.
const SQUARES = {
  "#": { name: "Wall", colour: "#98c1d9", solid: true },
  ".": { name: "Floor", colour: "#3d5a80", solid: false },
  S: { name: "Start", colour: "#5ad1ff", solid: false },
};
