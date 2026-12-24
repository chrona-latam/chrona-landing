/* The landing mascot, animated only while its educational panel is open. */
window.ChronaOrb=`<span class="neb-orb" aria-hidden="true">
        <canvas class="neb-canvas" width="160" height="160"></canvas><svg class="neb-face" viewBox="0 0 64 64" aria-hidden="true">
          <g class="mini-eyes">
            <ellipse cx="25" cy="31" rx="4.4" ry="5.4" fill="#fff"/>
            <ellipse cx="39" cy="31" rx="4.4" ry="5.4" fill="#fff"/>
            <g class="mini-pupils">
              <ellipse cx="25.4" cy="31.4" rx="2.3" ry="3" fill="#0b1030"/>
              <ellipse cx="38.6" cy="31.4" rx="2.3" ry="3" fill="#0b1030"/>
              <circle cx="26.3" cy="30" r=".8" fill="#fff"/><circle cx="39.5" cy="30" r=".8" fill="#fff"/>
            </g>
          </g>
          <path d="M29 39.5Q32 42 35 39.5" stroke="#9ff3ea" stroke-width="1.6" stroke-linecap="round" fill="none"/>
        </svg>
      </span>`;
window.paintChronaOrb=function(main){
  const ctx=main.getContext('2d');
  const N = 2600, TAU = Math.PI * 2;
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const pts = [];
  for (let k = 0; k < N; k++) pts.push({ u: rnd() * TAU, v: rnd() * TAU, du: 0.12 + rnd() * 0.22, s: 0.6 + rnd() ** 3 * 1.6, b: 0.45 + rnd() * 0.55 });
  const stops = [[63, 224, 208], [77, 124, 255], [155, 92, 255], [63, 224, 208]];
  function tint(x) {
    const f = (x % 1 + 1) % 1 * 3, i = Math.floor(f), t = f - i, a = stops[i], b = stops[i + 1];
    return [a[0] + (b[0] - a[0]) * t | 0, a[1] + (b[1] - a[1]) * t | 0, a[2] + (b[2] - a[2]) * t | 0];
  }
  function draw(time) {
    if (!ctx) return;
    const W = main.width, c = W / 2, R = W * 0.3, r = W * 0.12, t = time / 1000;
    ctx.clearRect(0, 0, W, W);
    ctx.globalCompositeOperation = "lighter";
    const tilt = 0.62 + Math.sin(t * 0.35) * 0.1, spin = t * 0.25;
    const ct = Math.cos(tilt), st = Math.sin(tilt);
    for (let k = 0; k < N; k++) {
      const p = pts[k];
      const u = p.u + t * p.du * 0.4, v = p.v + t * 0.35;
      const wob = 1 + 0.08 * Math.sin(3 * u + t * 0.8);
      const ring = R * wob + r * Math.cos(v);
      let x = ring * Math.cos(u + spin), y = ring * Math.sin(u + spin), z = r * Math.sin(v);
      const y2 = y * ct - z * st, z2 = y * st + z * ct;
      const ridge = 0.5 + 0.5 * Math.sin(16 * v + 4 * u - t * 1.6);
      const depth = 0.55 + 0.45 * (z2 / (R + r));
      const a = Math.min(1, Math.max(0, p.b * (0.35 + 0.9 * ridge) * depth * 1.25));
      const col = tint(Math.min(0.999, Math.max(0, (x / (R + r) + 1) / 2 * 0.66 + 0.02)));
      ctx.fillStyle = "rgba(" + col[0] + "," + col[1] + "," + col[2] + "," + a.toFixed(3) + ")";
      const sz = p.s * (W / 120);
      ctx.fillRect(c + x - sz / 2, c + y2 - sz / 2 - W * 0.01, sz, sz);
    }
    ctx.globalCompositeOperation = "source-over";
  }
  let last=0;
  function frame(now){
    if(!main.isConnected)return;
    if(document.hidden||window.matchMedia('(prefers-reduced-motion: reduce)').matches||window.ChronaAccessibility?.isMotionReduced()){
      draw(4000);return;
    }
    if(now-last>=65){last=now;draw(now)}
    requestAnimationFrame(frame);
  }
  draw(4000);
  requestAnimationFrame(frame);
};
