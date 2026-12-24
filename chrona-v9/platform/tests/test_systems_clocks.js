"use strict";
const assert=require('node:assert/strict');
const app=require('../app/app.js');
const plots=require('../app/ui/plots.js');
const registry=require('../backend/clock_registry.json');
const state=app._state();

// Group summaries count all members, rather than the four selected contributors.
const row=(field,p,range=true)=>({field,value:90,range_available:range,age_sex_percentile:p,reference_status:p>97.5?'above':'within'});
const rows=[row('glucose',50),row('hdl',80),row('triglycerides',40),row('hba1c',60),row('uric_acid',99),row('ldl',null,false)];
state.derived={biomarkers:rows};
const system={biomarkers:rows,contributors:rows.slice(0,4)};
assert.equal(app.systemRows(system).length,6);
const html=app.systemLevelsHtml(app.systemRows(system));
for(const [key,count] of [['optimal',3],['suboptimal',1],['outrange',1],['missing',1]])assert(html.includes(`class="${key}"><strong>${count}</strong>`));
assert.equal((html.match(/<strong>/g)||[]).length,4,'Categories do not overlap');
state.inputEvidence={glucose:{printedValue:'<90',printedUnit:'mg/dL'}};
assert(app.systemLevelsHtml(rows).includes('class="missing"><strong>2</strong>'),'A censored value is not an exact population position');
state.inputEvidence={};

// Both age series fit the same linear axis; unavailable estimates keep their gaps.
const points=[{date:'2025-01-01',value:22,age:44},{date:'2025-01-02',value:null,age:44},{date:'2025-01-11',value:95,age:45}];
const g=plots.clockTimelineGeometry(points,500);
assert(g.low<22 && g.high>95);
assert.equal(g.points[1].y,null);
assert(g.points[1].ageY!=null);
assert(Math.abs((g.points[1].x-g.points[0].x)/(g.points[2].x-g.points[0].x)-.1)<1e-10);
assert.equal(plots.clockTimelineGeometry([{date:'bad',value:5}],500),null);
assert.equal(plots.clockTimelineGeometry([{date:'2025-01-01',value:null,age:null}]),null);
assert(plots.clockTimelineGeometry([{date:'2025-01-01',value:45,age:45}],200).points[0].y>0);

// An old available estimate never becomes the latest exam's headline.
state.referenceData={clocks:registry};
const entry=(date,value,display)=>({labDate:date,profile:{ageYears:45},derived:{age:45,chrona_age:{display_age:display||String(value)},method_comparison:[{id:'chrona_age',status:'disponible',result:value}]}});
state.history=[entry('2026-01-01',44),entry('2026-02-01',18,'<20')];
const clock=app.clockList().find(c=>c.id==='chrona_age');
const card=app.clockTrendCardHtml(clock);
assert(card.includes('Último examen · 01-02-2026</span><strong>&lt;20'));
assert(!card.includes('cambio observado'),'No change is calculated across an unrepresentable value');
assert.equal((card.match(/class="clock-dot"/g)||[]).length,1);
state.history[1].derived.method_comparison[0].status='faltan_datos';
assert(app.clockTrendCardHtml(clock).includes('Último examen · 01-02-2026</span><strong>Sin cálculo'));
console.log('systems_full_coverage_and_independent_clock_timelines_ok');
