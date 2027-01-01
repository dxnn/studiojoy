// The arc of a game: the stamps it collects, in the order its type sets, and
// the checks the studio can tick for each from what it already holds (spec.md
// §6, ideas/doneness.md). Pure data and two pure functions, read by the client
// for the card at the top of Building and by the server for the one line the
// preamble carries — the same shape as achievement-shape.js, and for the same
// reason: one truth, two readers.
//
// A stamp is the person's call. The checks are hints, never gates: a kid who
// says "it feels good" with no sound in the game is making a decision, and the
// studio's job was to have said what a sound would do.
//
// ⚠️ Checks read names, not contents: the file list and the project row. A
// check that would need a file's bytes is not here (ideas/doneness.md, "The
// checks' reach").

const has = (files, test) => files.some((f) => test(f.path ?? f));
const under = (dir) => (p) => p.startsWith(`${dir}/`);
const is = (path) => (p) => p === path;

// One stamp: what to call it, the principle in a kid's words, what makers say
// about it, the checks, and the asks — each a short label and the request a
// press sends to the builder (public/wizard.js).
//
// ⚠️ A name carries no number. Where a stamp falls is the arc's business, and
// the Wizard writes "Step 3" from its position (public/wizard.js) — a number
// typed in here would be a second truth to keep, and wrong the moment a stamp
// moves or a type takes a different arc. Nothing else reads a name either:
// the tests hold ids, so these words are free to change.
//
// `auto` is a stamp whose checks are the whole of it: the studio can see it
// is done from the tree alone, so a game is moved past it without anybody
// pressing (stepAt, below; Dann, 2027-01-01 — *smart enough to skip steps
// you've obviously done, like making a SPEC.md file*). ⚠️ Only those: most
// stamps are a judgement — whether it feels good, whether it is fair — and a
// file being there says nothing about either.
const stamp = (id, name, principle, makers, checks, asks, { auto = false } = {}) => ({
  id, name, principle, makers, checks, asks, auto,
});
// An ask is what the builder is sent. With a `question` it wants the
// person's own words first — the Wizard asks it, in its own voice, and what
// is typed goes on the end of `text` (wizard.js).
const ask = (label, text, question = null) => ({ label, text, question });

// The stamps every arc shares.
const LOOKS = stamp(
  'looks', 'It looks like something',
  'A name, a look, a face. What is this, and who are you in it?',
  'Theme is what a player remembers; the rules are what they do.',
  [
    { text: 'the words in config/words.js', test: (f) => has(f.files, is('config/words.js')) },
    { text: 'the colours in config/look.js', test: (f) => has(f.files, is('config/look.js')) },
    { text: 'an icon.png beside the name', test: (f) => has(f.files, is('icon.png')) },
    { text: 'a hero.png over the chat and on the front page', test: (f) => has(f.files, is('hero.png')) },
  ],
  [
    ask('A title screen', 'Give it a title screen with the name and one line about the game.'),
    ask('Its own colours', 'Pick four colours for config/look.js that suit what the game is about.'),
  ],
  { auto: true },
);
const PLAYED = stamp(
  'played', 'Someone else played it',
  'Watch a friend play and say nothing. Write down where they got stuck.',
  'The only test that counts is somebody who is not you, and the rule is to shut up and watch.',
  [],
  [
    ask('A how-to-play line', 'Put a one-line how-to-play on the title screen so a friend knows what to press.'),
    // What watching is for: the one thing they saw goes straight to the builder.
    ask('Fix where they got stuck', 'Somebody new played it and got stuck. Make this clearer for a first-time player: ',
      'Where did your friend get stuck?'),
  ],
);
const OUT = stamp(
  'out', 'It’s out',
  'Publish it, send the link, watch the board.',
  'Finished beats perfect.',
  [
    { text: 'published', test: (f) => f.project.published === true },
    { text: 'the scoreboard on', test: (f) => f.project.scores_on === true },
  ],
  [ask('Score on the board', 'Put the score on the scoreboard when a run ends.')],
);

// What a blank game asks first: the sentence a template would have answered.
const WHAT = stamp(
  'what', 'What is this game?',
  'Try to describe it in one sentence: you are an X, and you do Y!',
  'Change the SPEC.md file after it is made, so it matches what you want.',
  [{ text: 'Goal: a SPEC.md file that describes the game', test: (f) => has(f.files, is('SPEC.md')) }],
  [ask('Write the spec', 'Write SPEC.md from this one sentence about the game: ',
    'Hey, tell me a little about the game you want to make.')],
  { auto: true },
);

export const ARCS = {
  arcade: [
    stamp(
      'moves', 'It moves!',
      'Make a toy before you make the full game: get one thing working and feeling good.',
      "“Find the fun first.” -- if the basic game loop isn't fun, more features won't save it.",
      [
        { text: 'a script in js/', test: (f) => has(f.files, under('js')) },
        { text: 'the controls in config/controls.js', test: (f) => has(f.files, is('config/controls.js')) },
      ],
      [
        ask('Make it move', 'Make just the basic game loop, none of the extra features. Just a little toy to test out the movements.'),
        ask('Change how it feels', 'Keep it a little toy, and change how the one thing you do in it feels: ',
          'What should feel different when you play? Faster, floatier, heavier?'),
      ],
    ),
    stamp(
      'loops', 'It loops!',
      'Something to gain, something to lose, and a reason to go again.',
      '"A game is a series of interesting decisions" -- and the loop makes the second play different from the first.',
      [{ text: 'the numbers in config/play.js', test: (f) => has(f.files, is('config/play.js')) }],
      [
        ask('Score and lives', 'Add a score and lives, and end the run when the lives are gone.'),
        ask('Levels', 'Add levels that get a little harder each time.'),
      ],
    ),
    LOOKS,
    stamp(
      'feels', 'It feels good',
      'Every action answers back: a sound, a flash, a shake.',
      'Juice: the same game with a sound and a flash on every hit feels twice as good and plays exactly the same.',
      [
        { text: 'a sound in assets/sounds/', test: (f) => has(f.files, under('assets/sounds')) },
        { text: 'a picture in assets/sprites/', test: (f) => has(f.files, under('assets/sprites')) },
      ],
      [
        ask('Sound and flash', 'Play a sound and flash the screen when something is hit.'),
        ask('A shake', 'Shake the screen a little when I lose a life.'),
      ],
    ),
    stamp(
      'fair', 'It’s fair',
      'Easy for the first thirty seconds, harder after. Play it five times and change one number.',
      'Difficulty is a curve, not a wall, and the first thirty seconds decide whether anyone stays.',
      [],
      [
        ask('A gentler start', 'Make the start slower and the ramp gentler.'),
        ask('Numbers into config', 'Move every number that changes how the game feels into config/play.js.'),
      ],
    ),
    PLAYED,
    OUT,
  ],
  'visual-novel': [
    stamp(
      'somebody', 'Somebody, somewhere',
      'A main character and a place to start.',
      'Every story is somebody wanting something, somewhere.',
      [
        { text: 'a face in assets/sprites/', test: (f) => has(f.files, under('assets/sprites')) },
        { text: 'a place in assets/images/', test: (f) => has(f.files, under('assets/images')) },
      ],
      [ask('The first scene', 'Write the first scene from one sentence about what happens: ',
        'Who is the story about, and what happens first?')],
    ),
    stamp(
      'ends', 'It ends',
      'Every path reaches an ending.',
      'A story that trails off was never a story.',
      [],
      [ask('An ending', 'Give the story an ending for every path a reader can take.')],
    ),
    stamp(
      'choices', 'Choices that matter',
      'A choice that changes what happens later, not only what is said next.',
      'Choice is what makes a story a game.',
      [],
      [ask('A switch', 'Add a switch that one choice sets and a later scene needs.')],
    ),
    LOOKS,
    stamp(
      'sounds', 'It sounds like something',
      'Music behind a scene, a noise on a moment.',
      'Music tells the reader how to feel before a word is read.',
      [
        { text: 'a track in assets/music/', test: (f) => has(f.files, under('assets/music')) },
        { text: 'a sound in assets/sounds/', test: (f) => has(f.files, under('assets/sounds')) },
      ],
      [ask('Music', 'Put music behind the first scene.')],
    ),
    stamp(
      'aloud', 'Read it aloud',
      'Read every line out loud. Cut anything you stumbled on.',
      'If it cannot be said, it cannot be read.',
      [],
      [ask('Shorter lines', 'Shorten every line that runs past two sentences.')],
    ),
    PLAYED,
    OUT,
  ],
  quiz: [
    stamp(
      'questions', 'Ten good questions',
      'Ask things that split people, not things with a right answer.',
      'A quiz is a mirror: every answer says who you are.',
      [{ text: 'the questions in config/questions.js', test: (f) => has(f.files, is('config/questions.js')) }],
      [ask('Ten questions', 'Write ten questions that sort people into the endings.')],
    ),
    stamp(
      'endings', 'Every ending is somebody',
      'Each result is a kind of person a player would be pleased to be.',
      'Nobody wants to be told they are the boring one.',
      [],
      [ask('Kinder endings', 'Give every ending a name and two lines that make that kind of person sound good.')],
    ),
    LOOKS,
    PLAYED,
    OUT,
  ],
  adventure: [
    stamp(
      'somewhere', 'Somewhere to stand',
      'A place to start, with a picture, and one thing in it to click on.',
      'An adventure is a place before it is a puzzle.',
      [
        { text: 'a place in assets/images/', test: (f) => has(f.files, under('assets/images')) },
        { text: 'the scenes in config/scenes.js', test: (f) => has(f.files, is('config/scenes.js')) },
      ],
      [ask('The first scene', 'Make the first scene from this, with the things in it to click on: ',
        'Where does it start, and what is there to click on?')],
    ),
    stamp(
      'locked', 'Something is locked',
      'A door that will not open until you have found the thing that opens it.',
      'A puzzle is a question the room asks and an answer the room hides.',
      [{ text: 'a thing in assets/sprites/', test: (f) => has(f.files, under('assets/sprites')) }],
      [ask('A key', 'Add a thing to pick up in one scene, and a door in another that only opens once it is carried.')],
    ),
    stamp(
      'ends', 'It ends',
      'A way through to the last scene, however long it takes.',
      'A player who cannot tell whether they are done will stop anyway.',
      [],
      [ask('An ending', 'Give the adventure a last scene the player can reach, with nothing left to click on.')],
    ),
    LOOKS,
    stamp(
      'answers', 'Everything answers',
      'Click anywhere and something is said — the room is never silent.',
      'The worst answer in an adventure is nothing; the second worst is "Nothing happens."',
      [{ text: 'a sound in assets/sounds/', test: (f) => has(f.files, under('assets/sounds')) }],
      [ask('More to say', 'Add a spot that says something for every big thing in every picture.')],
    ),
    PLAYED,
    OUT,
  ],
  racing: [
    stamp(
      'drives', 'It drives!',
      'A car that turns and goes, on a road, before anything else.',
      '“Find the fun first” — a car that feels good on an empty road is most of a racing game.',
      [
        { text: 'the numbers in config/play.js', test: (f) => has(f.files, is('config/play.js')) },
        { text: 'the controls in config/controls.js', test: (f) => has(f.files, is('config/controls.js')) },
      ],
      [ask('The feel', 'Tune TURN, THRUST and DRAG in config/play.js until the car feels quick but not slippery.')],
    ),
    stamp(
      'track', 'A track worth racing',
      'A loop with a long straight, a tight bend and nothing that crosses itself.',
      'A track is a rhythm: fast, slow, fast. Drive it ten times before you keep it.',
      [{ text: 'the track in config/track.js', test: (f) => has(f.files, is('config/track.js')) }],
      [ask('A better bend', 'Suggest one change to the track that would make the last bend more exciting.')],
    ),
    stamp(
      'rivals', 'Rivals who race',
      'Rivals you can beat on a good lap and lose to on a bad one.',
      'An opponent who is always ahead is a wall; one who is always behind is furniture.',
      [],
      [ask('Fairer rivals', 'Tune RIVAL_SPEED and RIVAL_WOBBLE so a good driver wins about half the time.')],
    ),
    LOOKS,
    stamp(
      'feels', 'It feels good',
      'Every bash, boost and lap answers back: a sound, a shake, a flash.',
      'Juice: the same race with a sound on every hit feels twice as fast and drives exactly the same.',
      [
        { text: 'a sound in assets/sounds/', test: (f) => has(f.files, under('assets/sounds')) },
        { text: 'a car in assets/sprites/', test: (f) => has(f.files, under('assets/sprites')) },
      ],
      [ask('A car', 'Draw a car at assets/sprites/car.png so the triangle has a face.')],
    ),
    PLAYED,
    OUT,
  ],
  knockdown: [
    stamp(
      'falls', 'It falls!',
      'Things that fall, stack and tumble — and a sling that throws.',
      '“Find the fun first” — one shot into a pile that falls well is most of a knock-down game.',
      [
        { text: 'the numbers in config/play.js', test: (f) => has(f.files, is('config/play.js')) },
        { text: 'the world in config/bodies.js', test: (f) => has(f.files, is('config/bodies.js')) },
      ],
      [ask('The throw', 'Tune PULL, GRAVITY and SHOT_WEIGHT in config/play.js until a shot feels strong but not wild.')],
    ),
    stamp(
      'knocks', 'It knocks!',
      'A pile worth hitting: it stands up on its own and comes down in a satisfying way.',
      'A good pile has a weak spot. Find it, then hide it a little.',
      [],
      [ask('A weak spot', 'Suggest one change to the pile in config/bodies.js that gives it a weak spot a clever shot can find.')],
    ),
    stamp(
      'puzzle', 'It’s a puzzle',
      'Not every shot works. The player has to think about where to hit.',
      'A puzzle is fair when the answer feels obvious afterwards.',
      [],
      [ask('Fewer shots', 'Tune SHOTS and POP so knocking everything down takes one good idea, not luck.')],
    ),
    LOOKS,
    stamp(
      'feels', 'It feels good',
      'Every crash and every target answers back: a sound, a flash, a wobble.',
      'Juice: the same crash with a thud on it hits twice as hard and plays exactly the same.',
      [
        { text: 'a sound in assets/sounds/', test: (f) => has(f.files, under('assets/sounds')) },
        { text: 'a target in assets/sprites/', test: (f) => has(f.files, under('assets/sprites')) },
      ],
      [ask('A target', 'Draw a target at assets/sprites/target.png so it has a face of its own.')],
    ),
    PLAYED,
    OUT,
  ],
  rollball: [
    stamp(
      'rolls', 'It rolls!',
      'A ball that goes where the stick says and stops when you let go.',
      '“Find the fun first” — a ball that feels good on an empty floor is most of a rolling game.',
      [
        { text: 'the numbers in config/play.js', test: (f) => has(f.files, is('config/play.js')) },
        { text: 'the controls in config/controls.js', test: (f) => has(f.files, is('config/controls.js')) },
      ],
      [ask('The feel', 'Tune ROLL, TOP and FRICTION in config/play.js until the ball feels quick but easy to steer.')],
    ),
    stamp(
      'maze', 'A maze worth rolling',
      'A way to the goal that takes some finding, with a hole or two to mind.',
      'A good maze shows you the goal early and makes you go the long way round.',
      [{ text: 'the level in config/level.js', test: (f) => has(f.files, is('config/level.js')) }],
      [ask('A trickier bit', 'Suggest one change to config/level.js that puts a hole beside the quickest way to the goal.')],
    ),
    stamp(
      'coins', 'Coins worth the detour',
      'Coins that tempt you off the quick way, so there is a choice to make.',
      'A reward is only interesting when it costs something to get.',
      [],
      [ask('A tempting coin', 'Suggest where in config/level.js a coin would be worth a risky detour.')],
    ),
    LOOKS,
    stamp(
      'feels', 'It feels good',
      'Every coin, bump and fall answers back: a sound, a flash, a wobble.',
      'Juice: the same maze with a chime on every coin rolls twice as nicely and plays exactly the same.',
      [{ text: 'a sound in assets/sounds/', test: (f) => has(f.files, under('assets/sounds')) }],
      [ask('A bump', 'Play a soft sound when the ball hits a wall hard, from assets/sounds/.')],
    ),
    PLAYED,
    OUT,
  ],
};

// A type's arc. A game with no type takes the arcade's with "What is it?" in
// front, since the one thing a template would have answered is what it is.
export const arcFor = (type) => ARCS[type] ?? [WHAT, ...ARCS.arcade];

// One stamp's checks against what the studio holds: `files` is the tree's
// list (paths or `{path}` rows) and `project` the row the client already has.
export const checks = (stampOf, facts) => stampOf.checks.map((c) => ({
  text: c.text, ok: Boolean(c.test(facts)),
}));

// The step a game is on: the stamps it holds (`stage`, a person's presses),
// moved past every `auto` stamp the tree says is done. One function for the
// Wizard, the Overview, the builder's preamble and the route that earns a
// stamp, so all four say the same step. ⚠️ Nothing is written by looking:
// the column moves when somebody earns the step this lands on.
export function stepAt(arc, stage, facts) {
  let at = Math.max(0, Math.min(stage ?? 0, arc.length));
  while (at < arc.length && arc[at].auto && checks(arc[at], facts).every((c) => c.ok)) at += 1;
  return at;
}
