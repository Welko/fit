/** User-perceived characters: an emoji (even 👍🏽 or 🇧🇷) counts as one. */
const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;

export const graphemes = text => (segmenter ? [...segmenter.segment(text)].map(s => s.segment) : Array.from(text));

/** The first `n` characters, counting each emoji as one. */
export const firstChars = (text, n) => graphemes(text).slice(0, n).join('');
