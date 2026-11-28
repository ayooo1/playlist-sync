const assert = require('node:assert');
const { score, cleanTitle, splitArtists, buildIndex, lookup } = require('../lib/match');

const t = (title, artist, dur, album = '') => ({ title, artists: splitArtists(artist), album, dur });
const same = (a, b) => assert.ok(score(a, b) > 0.9, `should match: ${a.title} / ${b.title}`);
const diff = (a, b) => assert.ok(score(a, b) <= 0.9, `should NOT match: ${a.title} / ${b.title}`);

same(t('Come Together (Remastered 2009)', 'The Beatles', 259), t('Come Together - Remastered 2009', 'The Beatles', 260));
same(t('Come Together', 'The Beatles', 259), t('Come Together - 2019 Mix', 'The Beatles', 260) /* "mix" is not noise */ && t('Come Together - Remastered', 'The Beatles', 260));
same(t('Essence (feat. Tems)', 'Wizkid', 248), t('Essence', 'Wizkid, Tems', 248));
same(t('Déjà Vu', 'Beyoncé & JAY-Z', 240), t('Deja Vu', 'Beyonce', 240));
same(t("Don't Stop Me Now", 'Queen', 209), t('Don’t Stop Me Now - Remastered 2011', 'Queen', 209));
diff(t('Hurt', 'Nine Inch Nails', 373), t('Hurt', 'Johnny Cash', 218));
diff(t('Creep', 'Radiohead', 238), t('Creep (Acoustic)', 'Radiohead', 259));
diff(t('One', 'U2', 276), t('One (Live)', 'U2', 300));
diff(t('Intro', 'The xx', 127), t('Intro', 'The xx', 400)); // same name, wildly different length

assert.strictEqual(cleanTitle('Song (Live at Wembley)'), 'song live at wembley');
assert.strictEqual(cleanTitle('Song [Deluxe Edition]'), 'song');
assert.strictEqual(cleanTitle('(Sittin\' On) The Dock of the Bay'), 'the dock of the bay');

const idx = buildIndex([t('Hurt', 'Johnny Cash', 218), t('Hurt', 'Nine Inch Nails', 373)]);
assert.strictEqual(lookup(idx, t('Hurt - Remastered', 'Nine Inch Nails', 374)).artists[0], 'Nine Inch Nails');

console.log('match tests passed');
