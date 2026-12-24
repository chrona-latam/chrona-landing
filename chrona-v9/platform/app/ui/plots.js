/* Presentation geometry only. References and percentiles come from the backend. */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.ChronaPlots = api;
}(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  const numeric = n => n == null || String(n).trim() === "" || !Number.isFinite(Number(n)) ? null : Number(n);
  const escape = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const format = n => new Intl.NumberFormat("es-CL", {maximumFractionDigits: 8, useGrouping: false}).format(n);
  const keys = ["p2_5","p10","p25","p50","p75","p90","p97_5"];

  function axisFormat(value) {
    const n=numeric(value);
    if(n==null)return "";
    return new Intl.NumberFormat("es-CL",{maximumSignificantDigits:4,useGrouping:false,
      notation:n!==0&&(Math.abs(n)<.001||Math.abs(n)>=100000)?"scientific":"standard"}).format(n);
  }

  function niceScale(values) {
    if(!values.length || values.some(v=>numeric(v)==null))return null;
    const minimum=Math.min(...values),maximum=Math.max(...values);
    const spread=Math.max(maximum-minimum,Math.max(Math.abs(minimum),Math.abs(maximum))*.05,1e-9);
    const start=minimum-spread*.18,end=maximum+spread*.18;
    const raw=(end-start)/4,power=10**Math.floor(Math.log10(raw));
    const step=[1,2,2.5,5,10].find(n=>n*power>=raw)*power;
    if(!Number.isFinite(step)||step<=0)return null;
    const low=Math.max(minimum>=0?0:-Infinity,Math.floor(start/step)*step);
    const high=Math.ceil(end/step)*step;
    if(!Number.isFinite(low)||!Number.isFinite(high)||!(high>low))return null;
    const ticks=Array.from({length:Math.round((high-low)/step)+1},(_,i)=>Number((low+i*step).toPrecision(12)));
    return {low,high,ticks,step};
  }

  function nearestPointIndex(points,x) {
    if(!points.length||!Number.isFinite(x))return -1;
    let index=0,distance=Infinity;
    points.forEach((point,i)=>{const d=Math.abs(point.x-x);if(Number.isFinite(d)&&d<=distance){index=i;distance=d;}});
    return distance===Infinity?-1:index;
  }

  // Snap to observed dates only. Touch gestures retain native page scrolling.
  function bindInspection(element,points,width,onSelect,currentIndex) {
    if(!element||!points.length)return;
    let last=-1;
    const inspect=event=>{
      const rect=element.getBoundingClientRect();
      if(!rect.width)return;
      const index=nearestPointIndex(points,(event.clientX-rect.left)/rect.width*width);
      if(index>=0&&(event.type==='pointerdown'||index!==(currentIndex?currentIndex():last))){last=index;onSelect(index,event.type==='pointermove');}
    };
    element.addEventListener('pointermove',event=>{if(event.pointerType==='mouse')inspect(event);});
    element.addEventListener('pointerdown',event=>{if(event.button===0){last=-1;inspect(event);}});
  }

  function rangeGeometry(value, low, high, central) {
    value = numeric(value); low = numeric(low); high = numeric(high);
    if (value == null || (low == null && high == null) || (low != null && high != null && high <= low)) return null;
    if (central && (central.some(n=>numeric(n)==null) || central[0] > central[1] || central[1] > central[2] || central[0] < low || central[2] > high)) return null;
    const values = [value,low,high].filter(n=>n!=null);
    const start = Math.min(...values), end = Math.max(...values);
    const spread = Math.max(end-start, Math.abs(end)*.1, .000001);
    if (!Number.isFinite(spread)) return null;
    const raw = spread/4, power = 10 ** Math.floor(Math.log10(raw));
    const step = [1,2,5,10].find(n=>n*power>=raw)*power;
    const minimum = Math.max(start >= 0 ? 0 : -Infinity, Math.floor((start-spread*.16)/step)*step);
    const maximum = Math.ceil((end+spread*.16)/step)*step;
    if (!Number.isFinite(minimum) || !Number.isFinite(maximum) || !(maximum>minimum)) return null;
    const x = n => (n-minimum)/(maximum-minimum)*100;
    return {minimum, maximum, marker:x(value), start:low==null?0:x(low), end:high==null?100:x(high),
      openStart:low==null, openEnd:high==null, central:central?central.map(x):null};
  }

  function intervalPlot({value, low, high, unit, central, label, formatter = format}) {
    value=numeric(value); low=numeric(low); high=numeric(high);
    const geometry = rangeGeometry(value,low,high,central);
    if (!geometry) return "";
    const css = n => Number(n).toFixed(3)+"%";
    const edge = geometry.marker<16 ? " is-near-start" : geometry.marker>84 ? " is-near-end" : "";
    const tick = (n, position, alignment) => `<span class="range-tick ${alignment}" style="left:${css(position)}">${escape(formatter(n))}</span>`;
    const bound=(text,position)=>`<span class="range-bound-label${position<18?' is-start':position>82?' is-end':''}" style="left:${css(position)}">${escape(text)}</span>`;
    const bounds=low!=null&&high!=null&&geometry.end-geometry.start<30
      ? bound(`${formatter(low)}–${formatter(high)}`,(geometry.start+geometry.end)/2)
      : (low==null?'':bound(formatter(low),geometry.start))+(high==null?'':bound(formatter(high),geometry.end));
    return `<div class="value-range ${central?"is-population":"is-laboratory"}" role="img" aria-label="${escape(label)}">` +
      `<div class="range-caption" aria-hidden="true"><span>${central?'Referencia poblacional':'Rango del laboratorio'}</span></div>` +
      `<div class="range-label-row" aria-hidden="true"><span class="range-value-label" style="left:clamp(0px,calc(${css(geometry.marker)} - 4.5rem),max(0px,calc(100% - 9rem)))"><small>Tu valor</small><strong>${escape(formatter(value))} <em>${escape(unit)}</em></strong></span></div>` +
      `<div class="range-track" aria-hidden="true">` +
      `<span class="range-interval${geometry.openStart?" is-open-start":""}${geometry.openEnd?" is-open-end":""}" style="left:${css(geometry.start)};width:${css(geometry.end-geometry.start)}"></span>` +
      (central ? `<span class="range-central" style="left:${css(geometry.central[0])};width:${css(geometry.central[2]-geometry.central[0])}"></span>` : "") +
      `<span class="range-person${edge}" style="left:${css(geometry.marker)}"></span></div>` +
      `<div class="range-boundaries" aria-hidden="true">${bounds}</div>` +
      `<div class="range-axis" aria-hidden="true">${tick(geometry.minimum,0,"is-start")}${tick((geometry.minimum+geometry.maximum)/2,50,"")}${tick(geometry.maximum,100,"is-end")}</div></div>`;
  }

  function populationPlot(row, formatter = format) {
    const anchors = row?.percentile_anchors || row?.anchors;
    const values = keys.map(key=>numeric(anchors?.[key]));
    if (!row?.range_available || values.some(n=>n==null) || values.some((n,i)=>i>0&&n<values[i-1])) return "";
    const unit = row.unit || anchors.unit || "";
    const central=[values[2],values[3],values[4]];
    const plot = intervalPlot({value:row.value,low:values[0],high:values[6],unit,central,formatter,
      label:`Tu valor: ${formatter(row.value)} ${unit}. Mitad central del grupo: ${formatter(values[2])} a ${formatter(values[4])}. Límites del grupo: ${formatter(values[0])} a ${formatter(values[6])}. Escala lineal en ${unit}.`});
    return plot ? plot + `<dl class="range-reading"><div class="is-central"><dt>Mitad central del grupo</dt><dd>${escape(formatter(values[2]))}–${escape(formatter(values[4]))} <span>${escape(unit)}</span></dd></div>` +
      `<div><dt>Límites del grupo</dt><dd>${escape(formatter(values[0]))}–${escape(formatter(values[6]))} <span>${escape(unit)}</span></dd></div></dl>` : "";
  }

  function laboratoryPlot(row, reference, formatter = format) {
    if (!reference || (reference.unit && row.unit && reference.unit!==row.unit)) return "";
    const unit = row.unit || reference.unit || "";
    return intervalPlot({value:row.value,low:reference.min,high:reference.max,unit,formatter,
      label:`Tu valor: ${formatter(row.value)} ${unit}. Rango del laboratorio: ${reference.texto || ""}. Escala lineal en ${unit}.`});
  }

  function positionStrip(row) {
    const p = numeric(row?.age_sex_percentile);
    if (!row?.range_available || p==null || p<0 || p>100) return "";
    const a=row.percentile_anchors || row.anchors;
    const values=keys.map(key=>numeric(a?.[key]));
    if(values.some(n=>n==null) || values.some((n,i)=>i>0&&n<values[i-1]))return "";
    const geometry=rangeGeometry(row.value,values[0],values[6],[values[2],values[3],values[4]]);
    if(!geometry)return "";
    return `<span class="position-strip" aria-hidden="true"><span class="strip-limits" style="left:${geometry.start.toFixed(3)}%;width:${(geometry.end-geometry.start).toFixed(3)}%"></span><span class="strip-central" style="left:${geometry.central[0].toFixed(3)}%;width:${(geometry.central[2]-geometry.central[0]).toFixed(3)}%"></span><i style="left:${geometry.marker.toFixed(3)}%"></i></span>`;
  }
  function timelineGeometry(points, anchors, width = 700) {
    if (!points.length || points.some(p=>numeric(p.value)==null || !Number.isFinite(Date.parse(p.date+'T12:00:00Z')))) return null;
    const context = [numeric(anchors?.p25),numeric(anchors?.p75)].filter(n=>n!=null);
    const values = points.map(p=>Number(p.value)).concat(context);
    const scale=niceScale(values);
    if(!scale)return null;
    const {low,high,ticks}=scale;
    const longest=Math.max(...ticks.map(v=>axisFormat(v).length));
    const height=width<180?320:width<300?280:340, margin={left:Math.min(Math.max(44,longest*6.5+12),width*.4),right:24,top:width<180?140:100,bottom:38};
    const plotWidth=width-margin.left-margin.right, plotHeight=height-margin.top-margin.bottom;
    const dates=points.map(p=>Date.parse(p.date+'T12:00:00Z'));
    const span=dates.at(-1)-dates[0];
    const x=i=>margin.left+(span?(dates[i]-dates[0])/span:.5)*plotWidth;
    const y=n=>margin.top+(high-n)/(high-low)*plotHeight;
    const dateIndices=[0];
    for(let i=1;i<points.length-1;i++)if(x(i)-x(dateIndices.at(-1))>66 && x(points.length-1)-x(i)>66)dateIndices.push(i);
    if(points.length>1)dateIndices.push(points.length-1);
    return {width,height,margin,low,high,ticks,plotWidth,plotHeight,dateIndices,points:points.map((p,i)=>({x:x(i),y:y(p.value)})),
      band:context.length===2?{top:y(anchors.p75),bottom:y(anchors.p25),median:numeric(anchors.p50)==null?null:y(anchors.p50)}:null};
  }
  function clockTimelineGeometry(points, width = 700) {
    const values = points.flatMap(p=>[numeric(p.value),numeric(p.age)]).filter(n=>n!=null);
    if (!values.length) return null;
    // Placeholder coordinates only locate dates; missing estimates stay null.
    const geometry = timelineGeometry(points.map(p=>({...p,value:numeric(p.value) ?? numeric(p.age) ?? values[0]})),
      {p25:Math.min(...values),p75:Math.max(...values)},width);
    if (!geometry) return null;
    const y = v => v==null ? null : geometry.margin.top+(geometry.high-v)/(geometry.high-geometry.low)*geometry.plotHeight;
    return {...geometry,band:null,points:geometry.points.map((point,index)=>({x:point.x,
      y:y(numeric(points[index].value)),ageY:y(numeric(points[index].age))}))};
  }
  return {rangeGeometry, intervalPlot, populationPlot, laboratoryPlot, positionStrip, timelineGeometry, clockTimelineGeometry, niceScale, axisFormat, nearestPointIndex, bindInspection};
}));
