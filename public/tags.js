// A tag: a word a game makes up for who or what a thing of its own is for,
// kept by the studio and given meaning by the game (GLOSSARY.md). The same
// rules wherever one is kept — on a level (level-editor.js) and on an
// achievement (achievement-shape.js). Pure, so the server reads it too.

export const MAX_TAG = 20;
export const MAX_TAGS = 4;

// A tag as it is kept: trimmed, one space between its words.
export const tagOf = (word) => String(word).trim().replace(/\s+/g, ' ');
export const isTag = (word) => typeof word === 'string' && word === tagOf(word)
  && word.length > 0 && word.length <= MAX_TAG;

// A list of tags read kindly: each as it is kept, none twice, four at most,
// and whatever is not a tag left out rather than refused.
export function tagList(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const word of list) {
    const tag = typeof word === 'string' ? tagOf(word) : null;
    if (tag !== null && isTag(tag) && !out.includes(tag) && out.length < MAX_TAGS) out.push(tag);
  }
  return out;
}
