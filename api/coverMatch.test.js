// node --test coverMatch.test.js   (from api/)
const test = require('node:test');
const assert = require('node:assert');
const m = require('./coverMatch');

const R = (artist, title, tracks, extra) => Object.assign({ _id: `${artist}|${title}`, artist, title, tracks: (tracks || []).map((t) => ({ title: t })), _hasCover: true }, extra);

test('normalizing', () => {
  assert.deepStrictEqual(m.tokens('Cumbia Beat, Vol. 2: Tropical Sounds'), ['cumbia', 'beat', 'vol', '2', 'tropical', 'sounds']);
  assert.deepStrictEqual(m.tokens('José & Sus Antillanos'), ['jose', 'and', 'sus', 'antillanos']);
  assert.deepStrictEqual(m.titleTokens('Abbey Road (Remastered)'), ['abbey', 'road']);
  assert.deepStrictEqual(m.artistTokens('Beatles, The'), ['beatles']);
  assert.ok(m.isCompilationArtist('VARIOUS ARTISTS'));
  assert.ok(m.isCompilationArtist('V/A'));
  assert.ok(!m.isCompilationArtist('Various Cruelties'));
});

test('titles', () => {
  assert.strictEqual(m.titleScore('Cumbia Beat Vol. 2', 'Cumbia Beat, Vol. 2: Tropical Sounds from Peru 1966-1983'), 0.9);
  assert.strictEqual(m.titleScore('Cumbia Beat Volume 2', 'Cumbia Beat, Vol. 2'), 1);
  assert.strictEqual(m.titleScore('Abbey Road (2019 Mix)', 'Abbey Road'), 1);
  assert.strictEqual(m.titleScore('Blue', 'Blue Train'), 0, 'short albums must match exactly');
  assert.strictEqual(m.titleScore('Blue', 'BLUE'), 1);
  assert.strictEqual(m.titleScore('Kind of Blue Legacy Edition', 'Kind of Blue'), 0.85);
});

test('artists', () => {
  assert.strictEqual(m.artistScore('The Beatles', 'BEATLES, THE'), 1);
  assert.strictEqual(m.artistScore('Sun Ra', 'Sun Ra & His Arkestra'), 0.8);
  assert.strictEqual(m.artistScore('Aniceto Y Sus Fabulosos', 'Various Artists'), 0);
});

test('Cumbia Beat Vol. 2: compilation found by title and song', () => {
  const entry = { artist: 'Aniceto Y Sus Fabulosos', album: 'Cumbia Beat Vol. 2', song: 'La Movedora' };
  const vol2 = R('Various Artists', 'Cumbia Beat, Vol. 2: Tropical Sounds from Peru 1966-1983', ['El Dragon', 'La Movedora']);
  const vol1 = R('Various Artists', 'Cumbia Beat:  Experimental Guitar Driven Tropical Sounds from Peru 1966-1976 Vol. 1', ['Ya Se Ha Muerto Mi Abuelo']);
  const best = m.pickBest(entry, [vol1, vol2]);
  assert.ok(best);
  assert.strictEqual(best.release, vol2);
  // without the song, still found (one compilation with that title)
  assert.strictEqual(m.pickBest({ artist: entry.artist, album: entry.album }, [vol1, vol2]).release, vol2);
});

test('wrong art is worse than none', () => {
  // artist matches, album not in the library: no cover from another album
  assert.strictEqual(m.pickBest({ artist: 'Sonny Sharrock', album: 'Guitar' }, [R('Sonny Sharrock', 'Ask The Ages')]), null);
  // a different artist's album with the same title
  assert.strictEqual(m.pickBest({ artist: 'Weezer', album: 'Greatest Hits' }, [R('Al Green', 'Greatest Hits')]), null);
  // two different compilations starting with the same words, no song to decide
  const a = R('Various Artists', 'Nigeria 70: The Definitive Story');
  const b = R('Various Artists', 'Nigeria 70: Lagos Jump');
  assert.strictEqual(m.pickBest({ artist: 'Fela Kuti', album: 'Nigeria 70' }, [a, b]), null);
  // ...but the song settles it
  const a2 = R('Various Artists', 'Nigeria 70: The Definitive Story', ['Allah Wakbar']);
  assert.strictEqual(m.pickBest({ artist: 'Fela Kuti', album: 'Nigeria 70', song: 'Allah Wakbar' }, [a2, b]).release, a2);
});

test('duplicates of one album are fine; the copy with art wins', () => {
  const cd = R('Horace Tapscott', 'The Dark Tree V.1', [], { _hasCover: false });
  const lp = R('HORACE TAPSCOTT', 'The Dark Tree V.1');
  assert.strictEqual(m.pickBest({ artist: 'Horace Tapscott', album: 'The Dark Tree V.1' }, [cd, lp]).release, lp);
});

test('title regex', () => {
  const re = new RegExp(m.titleRegex('Cumbia Beat Vol. 2'), 'i');
  assert.ok(re.test('Cumbia Beat, Vol. 2: Tropical Sounds'));
  assert.ok(new RegExp(m.titleRegex('Jose y sus Antillanos'), 'i').test('José y Sus Antillanos'));
  const short = new RegExp(m.titleRegex('Blue'), 'i');
  assert.ok(short.test('Blue') && short.test('Blue (Remastered)') && !short.test('Blue Train'));
  assert.doesNotThrow(() => new RegExp(m.titleRegex('Hits (Unmatched [Paren'), 'i'));
});

test('exact titles win; short compilation titles need the song', () => {
  const info = R('Galcher Lustwerk', 'Information');
  const redacted = R('Galcher Lustwerk', 'Information (Redacted)');
  assert.strictEqual(m.pickBest({ artist: 'Galcher Lustwerk', album: 'Information (Redacted)' }, [info, redacted]).release, redacted);
  assert.strictEqual(m.pickBest({ artist: 'Galcher Lustwerk', album: 'Information' }, [info, redacted]).release, info);
  const v1 = R('Gnod', 'Chronicles of Gnowt (Vol 1)');
  const v2 = R('Gnod', 'Chronicles of Gnowt (Vol 2)');
  assert.strictEqual(m.pickBest({ artist: 'Gnod', album: 'Chronicles of Gnowt (Vol 2)' }, [v1, v2]).release, v2);
  const dontAsk = R('COME', "DON'T ASK", ['Finish Line']);
  const full = R('Come', "Don't Ask Don't Tell (Expanded Edition)");
  assert.strictEqual(m.pickBest({ artist: 'Come', album: "Don't Ask Don't Tell (Expanded Edition)", song: 'Finish Line' }, [dontAsk, full]).release, full);
  assert.strictEqual(m.pickBest({ artist: 'Raica', album: 'Filaments' }, [R('Various Artists', 'Filaments')]), null);
  assert.strictEqual(m.pickBest({ artist: 'Raica', album: 'Filaments', song: 'Glow' }, [R('Various Artists', 'Filaments', ['Glow'])]).score > 1, true);
  assert.ok(new RegExp(m.titleRegex('5-3-8'), 'i').test('5-3-8'));
});
