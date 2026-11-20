# Knock It Down

Rules, as shipped:

- The levels are `LEVELS` in `config/bodies.js`, played in order. Each is a
  world — boxes that fall and stack, blocks that never move, balls that
  roll, and targets — and where its sling stands. The player has `SHOTS`
  shots a level to knock every target down; clearing one starts the next,
  and clearing the last wins the run.
- A shot is pulled back from the sling and let go — pressed anywhere on the
  game, dragged, released. It flies the opposite way to the pull at `PULL`
  pixels a second for every pixel pulled, up to `MAX_SPEED`; the band goes
  back at most `REACH`. With keys, up and down turn the aim, left and right
  change how hard, and fire lets go.
- Everything falls at `GRAVITY`, bounces by `BOUNCE` and grips by
  `FRICTION`. The shot is `SHOT_WEIGHT` times as heavy as a crate its size.
- A target is down when it is hit at `POP` pixels a second or harder, or
  when it leaves the world. Any two things meeting that hard is a crash.
- A shot is over when everything has stopped moving, or after `SETTLE`
  seconds. When a level's last shot is over with a target still standing,
  the run ends.
- The score is `TARGET_POINTS` for every target down, plus `SHOT_POINTS` for
  every shot left when a level's last target goes. It carries from level to
  level and goes on the scoreboard from the end screen.
- The game says these moments: `shot`, `crash`, `pop` (how many are down),
  `cleared` (a level's targets all down, with the shots it took), `level`
  (the one just cleared, when another follows) and `score`. Achievements are
  rules over them.

Ways to remix without code: the levels in the world editor — add, copy,
move and delete them; drag a thing, size it by its corner, turn it, drop in
boxes, blocks, balls and targets, move the sling — every number in
`config/play.js`, the words, the colours, and a target in
`assets/sprites/target.png`.

Ways that need a change to `js/knock.js`: shots of different kinds, a
different number of shots on each level, things that break into pieces, a
camera that follows the shot, joints and ropes, and anything a target does
beyond being knocked down.
