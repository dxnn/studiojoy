# Quests: things to do in the studio, and what they give

Dann, 2026-12-28, as a list of things to think about:

> red dots for things you should do like add dressing to your games. […]
> studio achievements, for doing quests — like publishing games? and
> decorating your games, making different kinds of games […] They give you
> studio experience points. And chips. You go up in studio levels by getting
> more studio exp. And your chips can power up your achievements, bringing
> more joy. And joy can buy gear […] a guide, that focuses you on your next
> studio quest, and helps you make the games.
>
> Trophies: achievements that have at least twenty joy can become trophies.
> They live in your trophy case. They can have tags. Some games may do
> something with this…
>
> A meta game, like a big quest where we work together to overcome obstacles

**Built 2026-12-28, from Dann's answers** — spec/ §3 and §6 are the record;
what follows is the thinking it came from, and it differs in these ways:

- **Many at once, not one next step.** "It's less about progressive
  revelation, and more about guiding makers to do the right things… There
  can be a hundred active quests at once… these are more like achievements,
  really." So §1's ladders are all open together, and §5's guide is the list
  on the wardrobe, nearest done first, with **Go** where the studio can take
  you there.
- **Each quest pays chips.** §3 recommended the weekly grant growing with
  rank; Dann chose a payout a step — "the weekly grant isn't the only source
  of chips anymore". 2, 5, 10, 20 by step, landing past the stash's 50.
- **Fifty, not twenty.** "Put an upper bound on joy per achievement: at 50,
  it becomes a trophy. More chips don't increase the joy, but they can raise
  the level of the trophy: it starts bronze, 50 more chips raise it to
  silver, and 100 more raise it to gold." So bronze 50, silver 100, gold 200.
- **Dots only on games you started**, cyan, for dressing. Quests for helping
  exist (two) but leave no dot.
- **The meta game is a literal game** — "like an adventure quest game, that
  uses everyone's trophy data" — built after this, in the studio.

- **A game is told its player's trophies**: name, rank (bronze, silver,
  gold), tags and the date, Dann's list, with the game and icon —
  `Achievements.trophies()`. An achievement takes up to four tags, under
  Share.

Still to build: the meta game, which wants *everyone's* trophies and not
only its player's — a second call, by alias — and more quests. TODO.md has
the line.

## What is there already

- **The arc** is this, for one game: stamps in order, checks the studio ticks
  from names, asks that land in the composer. It gives nothing and belongs to
  the game, not the person. Its *It looks like something* stamp already
  checks for `icon.png` and `hero.png`.
- **Chips** come from one place: 10 a week into a stash of 50
  (`CHIPS_A_WEEK`, `STASH_MOST`, `server/joy.js`). Put on an achievement of a
  published game they become **joy** for everybody who earns it. Joy buys
  gear at 20.
- A piece of gear has a **level**, from minutes played together. A game has
  **levels**. The word is taken twice.
- **The tree** is a season: a pin in the sidebar, a centre pane, joy for
  taking part, over on 6 January.
- Your own page is the wardrobe; everybody else's is their person page.

So the loop Dann describes is one link short. Today:

    weekly chips → joy on achievements → gear

With quests:

    quests → experience → rank → weekly chips → joy on achievements → gear

## 1. A quest

One thing a person does in the studio, proved by a row the studio already
keeps. Never by a press, and never by a file a helper can write — a quest
that feeds chips is a gate, where the arc's checks are only hints.

| quest | proved by |
| --- | --- |
| start a game | `projects.originator` |
| dress a game: a hero and an icon | the two files at its root — pictures, which `write_file` refuses, so a person made them |
| publish a game | `projects.published`, yours |
| somebody else earns an achievement in your game | their row, your game |
| put chips on an achievement | the `ledger` |
| make three kinds of game | `projects.type` over the games you started |
| help with somebody else's game | `helped`, as the sidebar's group |
| play together for half an hour | the minutes a gear level counts |
| draw a piece of gear, and wear a whole figure | `gear`, and what you wear |
| put a thing in a gallery | its row |
| earn 50 joy | the `ledger` |

Most come in sizes — one game published, three, ten — which is the same
quest with a bigger number.

## 2. Experience and rank

Experience is a sum over finished quests, worked out when asked for. Not a
currency: nothing spends it, so it needs no ledger and cannot be forged past
what the rows say. **Rank** is where that sum falls in a short list of
thresholds. "Level" would be the third meaning of the word in one studio.

## 3. Chips

⚠️ *Chips only by the weekly grant* is an invariant (CLAUDE.md). Two ways to
pay a quest:

- **Rank sets the weekly grant** — 10 at rank 1, one more a rank, to 15. The
  grant stays the only tap, so the invariant holds as written; one line in
  `grant` (`server/joy.js`). A quest never pays at once, which is quieter.
- **A quest pays chips when it is done** — a new reason in the `ledger`, the
  second thing that makes chips. Louder, and the stash's 50 cap swallows a
  payout made while it is full.

Recommended: the first. Rough size either way: twelve quests in three sizes
is at most a few weeks of grant over a person's whole time here.

## 4. The dot

A dot marks where the *current* quest is done: the game in the sidebar, the
pill, the button. One quest at a time, so one trail of dots — a dot on every
undressed game is thirty dots for somebody with thirty games, and nobody
reads the thirty-first.

⚠️ Crimson is danger and nothing else (CLAUDE.md). A red dot for "something
nice to do" spends that. Cyan is the studio speaking, which is what this is.

The cheapest first step needs none of the economy: the dot alone, on a game
you started that wears no hero or icon, lit only on the game you have open.

## 5. The guide

One card: the quest you are on, why, and a button that takes you there and
lights the trail. No model behind it — the arc's card is the pattern, and
the arc is already the guide for one game. It sits on your own page, with
one line of it in the sidebar's foot.

⚠️ **Guide** is taken: the story editor's questions, one card at a time.
This is the same shape for a different thing, so either the word widens or
this gets its own.

## 6. Trophies

- **What one is.** An achievement with 20 joy on it. That is rows, not a key
  in the file: chips are the `ledger`'s, so no `write_file` makes a trophy.
  Twenty chips is two weeks of grant, so they are scarce without a rule
  saying so.
- **The case.** Every trophy you hold, on your page and your person page.
  The catalog never says a name, only an alias, and that holds.
- **Tags.** Words the game's editors give it — `duck`, `boss`. These would
  be a key in `config/achievements.js`, and ⚠️ that file is shape-locked: a
  stray key costs somebody their editor, so the shape, the editor and the
  library move together (achievements library 4).
- **What a game may do with it.** Ask which tags its player holds trophies
  for, and get a list of words back — never which game, never who. A hat for
  holders of `duck`; a door that opens for `boss`. ⚠️ Any editor can tag an
  easy achievement `boss` and open somebody else's door. The brake is the 20
  chips. Among family that is enough; it would not be among strangers.
- ideas/achievements.md says "trophy" for any achievement in three places.
  Those want rewording if this lands.

## 7. The meta game

The same quests, added up across everybody, in a season. Obstacles are
thresholds — *ten games wearing a hero between us*, *500 joy earned this
month*, *six of us in one room* — met in order, each opening the next. It
lives where the tree lives now, and the tree ends on 6 January, so the slot
is about to be empty. What it gives wants deciding: joy for all who took
part is the tree's own answer.

It needs quests first. Built before them it is a second way of counting the
same things.

## Order, if any of it is built

1. The dot for dressing, alone. No economy, no names to agree.
2. Quests, experience and rank on your page, with the card. Still no chips.
3. Rank into the weekly grant. The economy decision.
4. Trophies and the case. The shape change.
5. The season.

## Questions

1. Names. **Quest** for the thing. **Rank** rather than level? What is the
   card called, given *guide* is taken? **Trophy**, **case**, **tag** as
   said?
2. Chips by rank through the weekly grant, or paid by the quest?
3. The dot: cyan, or is this where crimson gets a second meaning?
4. One quest at a time, or a list to pick from?
5. May a game ask about its player's trophy tags at all?
6. Does the season follow the tree in January, or wait for quests to settle?
