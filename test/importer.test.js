const assert = require('assert');
const I = require('../src/importer');
assert.deepStrictEqual(I.levelRange('Lvl 1-23'), { from: 1, to: 23 });
assert.deepStrictEqual(I.levelRange('Early Endgame', ['usually it is for 70+ level']), { from: 70 });
assert.deepStrictEqual(I.levelRange('Act 3-6'), {});
