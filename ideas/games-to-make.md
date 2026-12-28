# Games to make

Game ideas that are worked out enough to build from. Dann's, 2026-12-28.

## Ducks

> a game that teaches you about ducks: hidden picture find the ducks; what
> duck are you quiz; what duck is this quiz; multiplayer duck hunt but you
> feed them biscuits — hit their mouths and they'll smile wave honk fly off;
> hit their bellies and they'll get Xs on their eyes then poop then land on
> the ground, then fly off. All the mini games last for one minute in
> multiplayer mode. You can see everyone's cursor, like an X in an O.

**What it is in the studio.** One game, a blank page holding the multiplayer
library. Four rounds of a minute each, the same four alone. A game has one
type, so it cannot be a quiz *and* a canvas game by type: the two quizzes
are this game's own pages, and their questions a config file the builder
edits, not the Questions editor.

**What the studio already gives it.**

- The room, the waiting room, who is host, a round that starts and ends for
  everybody (`Multiplayer.lobby`, as Tag).
- Each player's own state, glided — a cursor is two numbers in it, small
  against the 24 KB a second the library allows a seat.
- Avatars and aliases for the scoreboard between rounds.
- Sound, saves, achievements, the scoreboard.
- Four real ducks in the big set already, as silhouettes: *Anas
  platyrhynchos* (mallard), *Anas crecca* (teal), *Anas discors*
  (blue-winged teal), *Anas flavirostris* (yellow-billed teal).

**What it needs that nobody can generate.**

- Pictures. The hidden-picture scene and the ducks to name want drawing or
  finding: the pixel editor stops at 256 a side, an upload does not.
- Facts. "Teaches you about ducks" is only true if the facts are. A list of
  eight to ten ducks with two true things each, checked by a person, is the
  game's real content — and the one part a helper should not be trusted with.

**The four rounds.**

1. *Find the ducks.* One picture, ducks hidden in it, a press on one finds
   it for whoever pressed first. The adventure editor's boxes-on-a-picture is
   the same idea, but that editor is its type's.
2. *What duck are you?* The quiz template's own shape — answers add up to an
   ending. Together, everybody answers at once and the room sees the spread.
3. *What duck is this?* A picture, four names, a fact on the answer.
4. *Biscuits.* Ducks cross the sky; a press throws a biscuit where the
   cursor is. In the mouth: a smile, a wave, a honk, away. In the belly: Xs
   for eyes, a poop, a sit on the ground, then away. Its own game with its
   own name and look, not a copy of the old console one.

**The cursor.** An X in an O for everybody, in each player's colour. On a
touchscreen there is no cursor until a finger is down, so there the mark is
where the last biscuit went.

**Who builds it.** Four mini-games and a room is past what the builder
plans well in one go (a plan is six pieces at most). Built by hand in the
game's mirror, as Tag was, it is one round a sitting, biscuits first: it is
the one that proves the cursors. That needs the game to exist first — made
in the studio, then pulled here.

**Left open.** Its name. Whether the pictures are the kids' drawings.
Whether a round's winner is the fastest or everybody who got it.

## An idle game, played together

> An idle game like trash cans but multiplayer?

Which game *trash cans* is, I could not tell: the mirrors hold a *Trash Can*
character in four of the asteroid games and no idle game.

The studio's side of it is one real question. An idle game earns while
nobody is there, and a **room** is memory: nothing of it is kept, and a
restart of the studio ends it. A shared idle world wants a room's
state kept as a row — which is the open question in CLAUDE.md, *does a room
need to outlive a deploy?*, asked by a game that cannot work without a yes.
Alone, the saves library already carries an idle game: a save and the time
it was made.
