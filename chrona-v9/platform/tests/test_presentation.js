'use strict';
const assert = require('node:assert/strict');
const evidence = require('../app/ui/evidence.js');
const app = require('../app/app.js');
const icons = require('../app/ui/icons.js');
const accessibility = require('../app/ui/accessibility.js');

// Stored preferences are allowlisted, do not coerce strings to enabled options,
// and never retain clinical or unexpected keys.
for (const input of [null, [], 'bad']) assert.deepEqual(accessibility.sanitize(input), accessibility.defaults);
const settings = accessibility.sanitize({textScale:'200',contrast:'url(javascript:bad)',motion:'false',links:true,profile:{age:40}});
assert.equal(settings.textScale,'200');
assert.equal(settings.contrast,'default');
assert.equal(settings.motion,false);
assert.equal(settings.links,true);
assert(!('profile' in settings));

// Laboratory decimals survive presentation instead of being rounded at 10.
for (const [value, expected] of [[13.8,'13,8'],[128.4,'128,4'],[1.21,'1,21'],[0.12,'0,12'],[0,'0'],[0.0001,'0,0001'],[140,'140']]) {
  assert.equal(evidence.formatValue(value), expected);
  assert.equal(app.formatValue(value), expected);
}
for (const invalid of [null, undefined, '', ' ', NaN, Infinity, 'unknown']) assert.equal(evidence.formatValue(invalid), '—');
// The text/table alternative must not turn user-supplied text into HTML.
const html = evidence.table('<script>caption</script>', ['Reference','Value'], [['<img src=x>',13.8]]);
assert(!html.includes('<script>'));
assert(!html.includes('<img src=x>'));
assert(html.includes('&lt;script&gt;'));
assert(html.includes('scope="row"') && html.includes('scope="col"'));
const empty = evidence.alternative('Sin datos', ['Fecha','Valor'], []);
assert(empty.includes('<details') && empty.includes('Sin datos disponibles.'));
// Shared/custom SVG references stay decorative; invalid names cannot inject markup.
assert.match(icons.icon('renal'), /ui\/icons\.svg(?:\?v=[a-f0-9]+)?#renal/);
assert(icons.icon('immune_inflammatory').includes('#immune_inflammatory'));
assert(icons.icon('renal').includes('aria-hidden="true"'));
assert(!icons.icon('"><script>alert(1)</script>').includes('<script>'));
console.log('presentation_precision_and_alternatives_ok');
// Confirmed supplementary values remain exportable in a separate section and
// never increase the comparator's coverage or enter its core biomarker list.
const state = app._state();
state.supplementary.free_t4.value = 1.21;
state.supplementary.free_t4.confirmed = true;
state.derived = {coverage:{available:0,total:31,pct:0}, biomarkers:[{field:'free_t4',value:1.21,unit:'ng/dL',range_available:false}], systems:[]};
const summary = app.consultationData();
assert.equal(summary.biomarkers.length,0);
assert.equal(summary.supplementaryBiomarkers.length,1);
assert.equal(summary.supplementaryBiomarkers[0].value,1.21);
assert.equal(summary.coverage.available,0);
assert(app.consultationText().includes('T4 libre: 1,21 ng/dL'));
console.log('supplementary_export_separation_ok');
