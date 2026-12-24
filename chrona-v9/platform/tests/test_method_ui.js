'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const app = require('../app/app.js');
const registry = JSON.parse(fs.readFileSync(path.join(__dirname,'../backend/clock_registry.json'),'utf8'));
const state = app._state();
state.referenceData = {clocks:registry};
for(const [index,clock] of registry.clocks.entries()) {
  clock.metric.status='disponible';
  clock.metric.value_display=index===2?'0,780':'6,65';
  clock.metric.detail='IC 95 % · datos de evaluación';
}
const snapshot=JSON.stringify(registry);
const empty=app.methodOverviewHtml(null);
assert.equal((empty.match(/Sin informe abierto/g)||[]).length,3);
assert(empty.indexOf('Clinical PhenoAge')<empty.indexOf('CHRONA Blood Age'));
assert(empty.indexOf('CHRONA Blood Age')<empty.indexOf('Chrona Age'));
assert(empty.includes('22 de los 31')&&empty.includes('70 %'));
const derived={method_comparison:[
  {id:'phenoage',status:'disponible',result:42.25},
  {id:'chrona',status:'no disponible',result:60},
  {id:'chrona_age',status:'disponible',result:19}
],chrona_age:{display_age:'<20'}};
const overview=app.methodOverviewHtml(derived);
assert(overview.includes('42,3 años'));
assert(overview.includes('No disponible con estos datos'));
assert(!overview.includes('60,0 años'));
assert(overview.includes('&lt;20 años'));
const evidence=app.methodMetricTilesHtml();
assert(evidence.includes('>0,780</span>'));
assert(evidence.includes('años de error medio'));
assert(evidence.includes('No mide años de error'));
assert(evidence.includes('no se compara directamente con MAE'));
assert(evidence.includes('no es un margen de error garantizado'));
assert(evidence.includes(registry.clocks[2].metric.warning));
assert(evidence.includes(registry.clocks[0].metric.source.path));
assert.equal(JSON.stringify(registry),snapshot,'Presentation must preserve the registry');
registry.clocks[1].requirement.min_fraction=.5;
assert(app.methodRequirementText(registry.clocks[1]).includes('16 de los 31'));
registry.clocks[0].metric.status='pendiente';
registry.clocks[0].metric.source.path='<script>source</script>';
const pending=app.methodMetricTilesHtml();
assert(pending.includes('Pendiente de evaluación'));
assert(pending.includes('&lt;script&gt;source&lt;/script&gt;'));
assert(!pending.includes('<script>'));
console.log('method_ui_registry_values_limits_and_missing_states_ok');
