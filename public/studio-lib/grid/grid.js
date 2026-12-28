// A level as a grid of squares, read from config/level.js: LEVELS, a list of
// levels, each rows of characters seen from above, and SQUARES, what each
// character is. The studio's level editor paints that file; this answers
// questions about it. Plain sums — nothing drawn, nothing kept but which
// level is being asked about — so the game, its robot and anything chasing
// through it all ask the same squares.
//
//   Grid.use(1)              ask about the second level from now on; it starts
//                            on the first, 0. False when there is no such level
//   Grid.levels              how many levels there are
//   Grid.level               which one is being asked about
//   Grid.tagged("race")      the levels holding that tag, as numbers to use():
//                            TAGS, a third list in the file, a list of words a
//                            level — who or what it is for, the game's to say
//   Grid.rows, Grid.cols     how big this level is
//   Grid.at(r, c)            the character in a square; "" outside the level
//   Grid.outside = " "       say once what is outside instead: a space, and the
//                            edge is a hole to fall off rather than a wall
//   Grid.solid(ch)           does that kind stop things? What SQUARES says of
//                            it; "#" does unless SQUARES says not, and so does ""
//   Grid.open(r, c)          can something move into that square?
//   Grid.where("S")          every square holding that character, as [r, c]
//   Grid.toWorld(r, c)       a square's middle, as [x, y]: a square is one unit
//                            across and the level's middle is 0, 0. On a 3D
//                            floor that y is z
//   Grid.toSquare(x, y)      the square a place is in, as [r, c]
//   Grid.key(r, c)           one number for a square, to keep in a Set
//   Grid.steps(r, c)         how many squares' walk every square is from that
//                            one: steps[Grid.key(r, c)], -1 where nothing can go
//   Grid.next(steps, r, c, nearer)  the square beside [r, c] to walk to, to
//                            get nearer to where steps was counted from — or
//                            further from it. A fifth argument, a function
//                            answering 0 to 1, breaks ties, so two chasers in
//                            one spot do not always choose alike
//   Grid.keepOut(body, size) push a round body out of every solid square near
//                            it, and stop it going further in, so it slides
//                            along a wall: { x, y, vx, vy }, or on a 3D floor
//                            { x, z, vx, vz }. A third argument, 0 to 1, is how
//                            much of the speed it hit with it bounces back with
//
// A row is counted from the top, the far end; a column from the left. A row
// shorter than the rest ends in spaces. On a page with no config/level.js
// there are no levels and every square is outside: nothing here throws.

const Grid = (function () {
  "use strict";

  const BESIDE = [[1, 0], [-1, 0], [0, 1], [0, -1]];

  // Read when asked rather than when loaded, so the order of the page's
  // script tags is nobody's problem.
  const list = () => (typeof LEVELS !== "undefined" && Array.isArray(LEVELS) ? LEVELS : []);
  const kinds = () => (typeof SQUARES !== "undefined" && SQUARES ? SQUARES : {});
  // Every level holding a tag, in the order they are played. A file with no
  // TAGS, or a level with no list of its own, holds none.
  const tagged = (word) => {
    const tags = typeof TAGS !== "undefined" && Array.isArray(TAGS) ? TAGS : [];
    return list().map((_, n) => n).filter((n) => Array.isArray(tags[n]) && tags[n].includes(word));
  };

  let level = 0;
  const NONE = [];
  const lines = () => {
    const rows = list()[level];
    return Array.isArray(rows) ? rows : NONE;
  };
  // How wide the level is, worked out once for as long as it has the same
  // rows: every question here asks, and a chase asks thousands of times.
  let measured = null;
  let tall = 0;
  let wide = 0;
  const colCount = () => {
    const rows = lines();
    if (rows !== measured || rows.length !== tall) {
      measured = rows;
      tall = rows.length;
      wide = rows.reduce((most, row) => Math.max(most, String(row).length), 0);
    }
    return wide;
  };
  const rowCount = () => lines().length;

  function use(n) {
    if (!Number.isInteger(n) || n < 0 || n >= list().length) return false;
    level = n;
    return true;
  }

  const inside = (r, c) => r >= 0 && c >= 0 && r < rowCount() && c < colCount();
  // What every square outside the level is: "", which is solid, until the
  // game says a character of its own — a space, for an edge to fall off.
  let outside = "";
  // Past the end of a short row is a space, as the level editor reads it.
  function at(r, c) {
    if (!inside(r, c)) return outside;
    const row = String(lines()[r]);
    return c < row.length ? row[c] : " ";
  }

  function solid(ch) {
    if (ch === "") return true;
    const kind = kinds()[ch];
    return kind && typeof kind.solid === "boolean" ? kind.solid : ch === "#";
  }
  const open = (r, c) => !solid(at(r, c));
  // Somewhere a walk can go: open, and in the level — outside has no end.
  const walkable = (r, c) => inside(r, c) && open(r, c);
  const key = (r, c) => r * colCount() + c;
  const toWorld = (r, c) => [c - (colCount() - 1) / 2, r - (rowCount() - 1) / 2];
  const toSquare = (x, y) => [Math.round(y + (rowCount() - 1) / 2), Math.round(x + (colCount() - 1) / 2)];

  function where(ch) {
    const out = [];
    lines().forEach((row, r) => {
      for (let c = 0; c < String(row).length; c += 1) if (row[c] === ch) out.push([r, c]);
    });
    return out;
  }

  // Outward from one square, a square at a time, over squares that are open.
  function steps(r0, c0) {
    const out = new Array(rowCount() * colCount()).fill(-1);
    if (!walkable(r0, c0)) return out;
    out[key(r0, c0)] = 0;
    const queue = [[r0, c0]];
    for (let i = 0; i < queue.length; i += 1) {
      const [r, c] = queue[i];
      for (const [dr, dc] of BESIDE) {
        if (!walkable(r + dr, c + dc) || out[key(r + dr, c + dc)] >= 0) continue;
        out[key(r + dr, c + dc)] = out[key(r, c)] + 1;
        queue.push([r + dr, c + dc]);
      }
    }
    return out;
  }

  // The square beside this one that is nearest to — or furthest from — where
  // `field` was counted from. Staying put is an answer when getting away.
  function next(field, r, c, nearer, pick) {
    let best = nearer ? null : [r, c];
    let score = nearer ? Infinity : field[key(r, c)];
    for (const [dr, dc] of BESIDE) {
      if (!walkable(r + dr, c + dc)) continue;
      const d = field[key(r + dr, c + dc)];
      if (!(d >= 0)) continue;
      const mine = d + (typeof pick === "function" ? pick() * 0.6 : 0);
      if (nearer ? mine < score : mine > score) {
        score = mine;
        best = [r + dr, c + dc];
      }
    }
    return best || [r, c];
  }

  // A solid square is a square; a body is a circle on the floor. For each
  // solid square around it, the nearest point of that square: closer than the
  // body's size, and the body is pushed back out and stops going that way —
  // or comes back off it with `bounce` of the speed it went in with.
  function keepOut(body, size, bounce) {
    const back = 1 + (bounce > 0 ? Math.min(1, bounce) : 0);
    // The floor is x and y, or in 3D x and z: whichever the body has.
    const deep = "z" in body ? "z" : "y";
    const speed = "v" + deep;
    const [r0, c0] = toSquare(body.x, body[deep]);
    for (let r = r0 - 1; r <= r0 + 1; r += 1) {
      for (let c = c0 - 1; c <= c0 + 1; c += 1) {
        if (open(r, c)) continue;
        const [wx, wy] = toWorld(r, c);
        const nx = Math.max(wx - 0.5, Math.min(wx + 0.5, body.x));
        const ny = Math.max(wy - 0.5, Math.min(wy + 0.5, body[deep]));
        const dx = body.x - nx;
        const dy = body[deep] - ny;
        const d = Math.hypot(dx, dy);
        if (d >= size) continue;
        if (d === 0) {
          // Its middle is inside the square: out by whichever side is nearer.
          if (Math.abs(body.x - wx) > Math.abs(body[deep] - wy)) body.x = wx + (Math.sign(body.x - wx) || 1) * (0.5 + size);
          else body[deep] = wy + (Math.sign(body[deep] - wy) || 1) * (0.5 + size);
          continue;
        }
        const ux = dx / d;
        const uy = dy / d;
        body.x = nx + ux * size;
        body[deep] = ny + uy * size;
        const into = (body.vx || 0) * ux + (body[speed] || 0) * uy;
        if (into < 0) {
          body.vx = (body.vx || 0) - back * into * ux;
          body[speed] = (body[speed] || 0) - back * into * uy;
        }
      }
    }
  }

  return {
    use, at, solid, open, where, toWorld, toSquare, key, steps, next, keepOut, tagged,
    get levels() { return list().length; },
    get level() { return level; },
    get outside() { return outside; },
    // One character, or "" to have the wall back; anything else is ignored.
    set outside(ch) { if (typeof ch === "string" && ch.length <= 1) outside = ch; },
    get rows() { return rowCount(); },
    get cols() { return colCount(); },
  };
})();
