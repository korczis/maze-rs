// og.mjs: the card's SVG, its PNG through rsvg-convert, the SVG fallback and the size readers.
import assert from 'node:assert/strict';
import test from 'node:test';
import { HEIGHT, WIDTH, card, cardName, format, pngSize, render, svgSize, wrap } from '../og.mjs';
import { NEEDS_RENDERER } from './helpers.mjs';

const colours = { background: '#0b1a3a', accent: '#1d4ed8' };
const sample = {
  name: 'kit Demo',
  label: 'Tech article',
  title: 'Getting started with <the> kit & its gate',
  description: 'Run the step after the build and before the deploy.',
  url: 'https://example.github.io/kit/docs/guide.html',
};

test('wrap keeps words, cuts an over-long word and ends a cut text in an ellipsis', () => {
  assert.deepEqual(wrap('one two three', 7, 3), ['one two', 'three']);
  assert.deepEqual(wrap('one two three four', 7, 1), ['one two…']);
  assert.deepEqual(wrap('abcdefghij', 5, 2), ['abcd…']);
  assert.deepEqual(wrap('a, b, c, d', 4, 1), ['a…']);
});

test('cardName: one flat name per route', () => {
  assert.equal(cardName(''), 'index');
  assert.equal(cardName('docs/'), 'docs');
  assert.equal(cardName('docs/guide.html'), 'docs-guide');
  assert.equal(cardName('a b/ü.htm'), 'a-b-');
});

test('card: an escaped 1200x630 SVG with the brand mark, the commit only when given', () => {
  const svg = card(sample, colours);
  assert.match(svg, /^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" width="1200" height="630"/);
  assert.match(svg, />K<\/text>/);
  assert.match(svg, /&lt;the&gt; kit<\/tspan>.*&amp; its gate/);
  assert.match(svg, /example.github.io\/kit\/docs\/guide.html/);
  assert.doesNotMatch(svg, /commit/);
  assert.match(card({ ...sample, commit: '0123456789abcdef' }, colours), />commit 0123456</);
  assert.deepEqual(svgSize(svg), { width: WIDTH, height: HEIGHT });
  const long = card({ ...sample, title: 'word '.repeat(40) }, colours);
  assert.equal((long.match(/<tspan/g) ?? []).length, 3 + 1);
});

test('size readers: PNG header, SVG width and height or viewBox', () => {
  assert.equal(pngSize(Buffer.from('not a png at all, not at all')), null);
  assert.equal(pngSize(Buffer.alloc(4)), null);
  assert.equal(svgSize('<html></html>'), null);
  assert.deepEqual(svgSize('<svg viewBox="0 0 1200 630">'), { width: 1200, height: 630 });
  assert.equal(svgSize('<svg width="10">'), null);
});

const og = { format: 'auto', renderer: 'rsvg-convert' };

test('format: svg on request; without the renderer the fallback, or a refusal for png', () => {
  assert.equal(format({ ...og, format: 'svg' }), 'svg');
  assert.equal(format({ ...og, renderer: 'no-such-renderer-site-kit' }), 'svg');
  assert.throws(() => format({ ...og, format: 'png', renderer: 'no-such-renderer-site-kit' }),
    /could not run \(ENOENT\); install librsvg/);
});

test('format: png when the renderer runs', { skip: NEEDS_RENDERER }, () => {
  assert.equal(format(og), 'png');
});

test('render: a 1200x630 PNG', { skip: NEEDS_RENDERER }, () => {
  const png = render(card(sample, colours), 'rsvg-convert', 'docs-guide');
  assert.deepEqual(pngSize(png), { width: WIDTH, height: HEIGHT });
});

test('render: a renderer that fails is a refusal naming the card', () => {
  assert.throws(() => render('<svg/>', 'false', 'x'), /false refused the card 'x' \(exit 1\)/);
});
