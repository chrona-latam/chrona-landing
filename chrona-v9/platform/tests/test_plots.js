"use strict";
const assert = require('node:assert/strict');
const plots = require('../app/ui/plots.js');

// Values outside the interval remain outside its band, on a linear value axis.
for(const value of [0,50,70,99,100,1000]) {
  const g=plots.rangeGeometry(value,70,99);
  assert(g.minimum<=Math.min(value,70) && g.maximum>=Math.max(value,99));
  assert(g.marker>=0 && g.marker<=100);
  if(value>99)assert(g.marker>g.end);
  if(value<70)assert(g.marker<g.start);
  assert(Math.abs((g.end-g.start)/(99-70)-(g.marker-g.start)/(value-70 || 1))<1e-8 || value===70);
}
assert(plots.rangeGeometry(0,null,5).openStart);
assert(plots.rangeGeometry(9,5,null).openEnd);
for(const args of [[null,70,99],[2,null,null],[2,4,3],[2,3,3],[Infinity,0,5],[-1e308,-1e308,1e308]])assert.equal(plots.rangeGeometry(...args),null);
const row={value:1.21,unit:'ng/dL',range_available:true,age_sex_percentile:60,percentile_anchors:{p2_5:.6,p10:.7,p25:.8,p50:.9,p75:1,p90:1.1,p97_5:1.2}};
const html=plots.populationPlot(row);
assert(html.includes('1,21') && html.includes('ng/dL'));
assert(html.includes('Mitad central del grupo') && html.includes('Límites del grupo'));
assert(!html.includes('<path'), 'An interval plot must not suggest an estimated density');
assert.equal(plots.laboratoryPlot(row,{min:.9,max:1.7,unit:'pmol/L'}),'');
assert.equal(plots.populationPlot({...row,range_available:false}),'');
assert.equal(plots.populationPlot({...row,percentile_anchors:{...row.percentile_anchors,p25:2}}),'');
assert(plots.laboratoryPlot(row,{min:.9,max:1.7,unit:'ng/dL',texto:'<img src=x>'}).includes('&lt;img'));
assert.equal(plots.positionStrip({...row,age_sex_percentile:null}),'');
const stripGeometry=plots.rangeGeometry(row.value,.6,1.2,[.8,.9,1]);
assert(plots.positionStrip(row).includes(`<i style="left:${stripGeometry.marker.toFixed(3)}%"`),'Miniature and detail use the same value axis');

// Time spacing reflects the actual interval, including irregular sampling.
const points=[{date:'2026-01-01',value:90},{date:'2026-01-02',value:90},{date:'2026-01-11',value:90}];
const g=plots.timelineGeometry(points,null,350);
assert(Math.abs((g.points[1].x-g.points[0].x)/(g.points[2].x-g.points[0].x)-.1)<1e-10);
assert(g.points.every(p=>Number.isFinite(p.y)),'Equal values still need a finite scale');
assert.equal(plots.timelineGeometry([{date:'bad',value:90}],null),null);
assert.equal(plots.timelineGeometry([],null),null);
assert(plots.timelineGeometry([points[0]],null,200).points[0].x>52);

// Axis labels are legible tick positions, never rounded measurement values.
for(const values of [[98,106,103,100],[.12,.2,.3],[0,0],[-20,-5,0],[1e-8,3e-8],[1e6,2e6]]){
  const scale=plots.niceScale(values);
  assert(scale.low<=Math.min(...values)&&scale.high>=Math.max(...values));
  assert(scale.ticks.length>=2&&scale.ticks.length<=8);
  assert(scale.ticks.every(n=>Number.isFinite(n)&&plots.axisFormat(n)!==''));
  assert(new Set(scale.ticks.map(plots.axisFormat)).size===scale.ticks.length,'Distinct ticks retain distinct labels');
  if(Math.min(...values)>=0)assert(scale.low>=0,'Positive readings need no negative scale padding');
}
assert.equal(plots.niceScale([Infinity]),null);
assert.equal(plots.niceScale([-1e308,1e308]),null);
assert.equal(plots.niceScale([]),null);
assert(plots.axisFormat(1e-8).includes('E'),'Small ticks must not all round to zero');
assert.equal(plots.nearestPointIndex([{x:0},{x:10},{x:100}],40),1);
assert.equal(plots.nearestPointIndex([{x:0},{x:10},{x:100}],55),2,'An equal distance prefers the later observation');
assert.equal(plots.nearestPointIndex([],0),-1);
const extremeRange=plots.intervalPlot({value:1000,low:70,high:99,unit:'mg/dL',label:'example'});
assert(extremeRange.includes('70–99'),'Close boundary labels combine without changing their positions');
assert(extremeRange.includes('1000 <em>mg/dL</em>'),'The exact value and unit stay on the marker');

const app=require('../app/app.js');
const state=app._state();
state.derived={biomarkers:[{field:'crp',value:.14,unit:'mg/dL',range_available:true,percentile_anchors:row.percentile_anchors,age_sex_percentile:60}]};
state.inputEvidence={crp:{printedValue:'<1,4',printedUnit:'mg/L'}};
const limited=app.biomarkerDetailHtml('crp');
assert(limited.includes('&lt;1,4 <small>mg/L</small>'),'A bound retains its original unit');
assert(!limited.includes('class="value-range '),'A censored value has no exact marker');
assert(!app.biomarkerCardHtml(state.derived.biomarkers[0]).includes('class="position-strip"'));
console.log('plots_value_axes_units_limits_precision_and_real_time_ok');
