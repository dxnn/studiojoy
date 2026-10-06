// Tunables typed into a game's code by hand (spec.md §8, §14). A tunable is a
// number a player would feel — a speed, a rate, a duration, a volume — and it
// lives in config/ under a name, where a person tunes it in a form. The
// preamble says so, and shows the swap, and a builder still wrote `420 * dt`
// beside it about one fire in four: so a fire's own additions are looked at
// before it ends, and it gets one more turn to move what is found.
//
// Not every number. The shape of a drawing — an eye at w * 0.22, a line 3
// wide — belongs to the code that draws it, and was most of what a count of
// every number caught. These are the four kinds that are never drawing: a rate
// times dt, a value put straight into State, a sound's volume, a timer's
// delay. 0, 1, 2 and ½ are arithmetic. Shared with probes/probe-prompt-eval.mjs,
// so what the studio asks for is what the probe scores.

const ARITHMETIC = new Set(['0', '1', '2', '0.5', '-1']);
const NUMBER = String.raw`-?(?:\d+\.?\d*|\.\d+)`;
const KINDS = [
  new RegExp(String.raw`(?<![\w.$])(${NUMBER})\s*\*\s*dt\b|\bdt\s*\*\s*(${NUMBER})(?![\w.$])`),
  new RegExp(String.raw`State\.[\w.[\]]+\s*[-+*/]?=\s*(${NUMBER})\s*[;,)]`),
  new RegExp(String.raw`State\.reset\(.*?(?<![\w.$])(${NUMBER})(?![\w.$])`),
  new RegExp(String.raw`Sound\.(?:play|loop)\([^,()]+,\s*(${NUMBER})`),
  new RegExp(String.raw`set(?:Timeout|Interval)\(.*,\s*(${NUMBER})\s*\)`),
];

// The game's own code: its js/, but never js/robot.js, whose numbers are the
// robot's and stay in it.
export const isGameCode = (rel) => /^js\/.+\.m?js$/.test(rel) && rel !== 'js/robot.js';

// The lines `after` added to `before` that type a tunable in by hand.
export function strayTunables(before, after) {
  const old = new Set(String(before ?? '').split('\n').map((l) => l.trim()));
  const out = [];
  for (const raw of String(after ?? '').split('\n')) {
    const line = raw.trim();
    if (!line || old.has(line)) continue;
    const code = line.replace(/\/\/.*$/, '').replace(/(["'`])(?:\\.|(?!\1)[^\\])*\1/g, '""');
    for (const kind of KINDS) {
      const m = kind.exec(code);
      const n = m && (m[1] ?? m[2]);
      if (n && !ARITHMETIC.has(String(Number(n)))) { out.push(line); break; }
    }
  }
  return out;
}

// The one [studio] turn a fire gets for them. Its note before this stands as
// the reply (orchestrator.js), so this asks for the move and nothing more.
const MAX_SHOWN = 8;
export function tunableNote(lines) {
  const shown = lines.slice(0, MAX_SHOWN);
  const more = lines.length - shown.length;
  return [
    '[studio] One thing before you finish. These lines type a tunable — a number a player would feel —',
    'straight into js/:',
    ...shown,
    ...(more > 0 ? [`…and ${more} more like them.`] : []),
    'Give each a name in config/ with a comment a ten-year-old can read — config/play.js unless another',
    'file fits — and read it from there. Your note above is what the person reads, so there is nothing',
    'more to say once they are moved.',
  ].join('\n');
}
