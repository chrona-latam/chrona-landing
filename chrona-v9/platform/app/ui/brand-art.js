// CHRONA landing, be5076a. Draw a single still for the clinical workspace.
(() => {
  const canvas = document.createElement('canvas');
  const ctx = canvas && canvas.getContext("2d");
  if (!ctx) return;
  const { sin, cos, sqrt, atan2, exp, min, PI } = Math;
  const TAU = PI * 2;
  let seed = 42;
  const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

  // Capa de partículas (blanco + alfa, con estelas) que luego se tiñe con el degradado de marca.
  const layer = document.createElement("canvas");
  const lctx = layer.getContext("2d");
  let size = 0, scale = 1, spectrum = null, particles = [], haze = [];

  function build() {
    const small = window.innerWidth < 700;
    const count = 17000;
    const hazeCount = small ? 800 : 1800;
    seed = 42;
    particles = new Array(count);
    for (let k = 0; k < count; k++) {
      particles[k] = {
        u: random() * TAU, v: random() * TAU,
        du: (0.010 + random() * 0.028) * (random() < 0.5 ? 1 : 0.6),
        dv: 0.05 + random() * 0.12,
        size: random() ** 4 * 1.9 + 0.55,
        base: 0.5 + 0.9 * random(),
        ph: random() * TAU, amp: random() * 7
      };
    }
    haze = new Array(hazeCount);
    for (let k = 0; k < hazeCount; k++) {
      haze[k] = {
        u: random() * TAU, v: random() * TAU,
        spread: 40 + random() ** 1.6 * 300, ang: random() * TAU,
        spin: (random() - 0.5) * 0.12, size: random() * 2.2 + 0.6,
        base: 0.05 + random() * 0.32, ph: random() * TAU
      };
    }
  }

  function resize() {
    const css = 720;
    const next = Math.round(min(css * min(window.devicePixelRatio || 1, 1.6), 1400));
    if (next === size) return;
    size = next;
    canvas.width = canvas.height = layer.width = layer.height = size;
    scale = size / 1440;
    spectrum = ctx.createLinearGradient(size * 0.25, size * 0.24, size * 0.75, size * 0.76);
    ["#44ffe1", "#1ecddd", "#3276ff", "#8552ff", "#cd8dff"].forEach((c, i) => spectrum.addColorStop(i / 4, c));
  }

  // Superficie: la misma familia de la figura original, ahora dependiente del tiempo.
  function surface(u, v, t, out) {
    const twist = v + 2 * u + 0.6 * sin(3 * u + 0.25 * sin(t * 0.21));
    const r = 365 + 53 * sin(3 * u + 1 + 0.35 * sin(t * 0.17)) + 154 * cos(twist) + 42 * sin(4 * u + v + t * 0.23);
    out.x = r * cos(u) + 62 * sin(twist);
    out.y = r * sin(u) * 0.94 + 89 * sin(twist) - 36 * cos(2 * u + 0.3 * sin(t * 0.13));
  }

  // Huella digital: surcos concéntricos deformados con un bucle (loop) y un delta.
  function ridge(x, y, t) {
    const dx = x + 40, dy = (y - 30) * 1.18;
    let d = sqrt(dx * dx + dy * dy);
    d += 22 * sin(atan2(dy, dx) * 2 + t * 0.07);
    d += 70 * exp(-((x - 190) ** 2 + (y + 170) ** 2) / 52000);
    d -= 45 * exp(-((x + 260) ** 2 + (y - 210) ** 2) / 38000);
    const c = 0.5 + 0.5 * cos(d * 0.125 - t * 0.55);
    return 0.16 + 1.25 * c * c * c * c;
  }

  const p = { x: 0, y: 0 };
  function frame(t) {
    const rot = t * TAU / 90 - 0.24;
    const cr = cos(rot), sr = sin(rot), half = size / 2;
    lctx.globalCompositeOperation = "source-over";
    lctx.clearRect(0, 0, size, size);
    lctx.globalCompositeOperation = "lighter";
    lctx.fillStyle = lctx.strokeStyle = "#fff";
    const dot = Math.max(scale * 1.55, 0.6);

    // Meridianos de luz que fluyen: la textura sedosa de la figura original.
    const lines = size < 700 ? 34 : 56;
    lctx.lineWidth = Math.max(scale * 1.3, 0.6);
    for (let j = 0; j < lines; j++) {
      const v = TAU * j / lines + t * 0.07;
      lctx.beginPath();
      for (let i = 0; i <= 200; i++) {
        surface(TAU * i / 200, v, t, p);
        const X = half + (p.x * cr - p.y * sr) * scale, Y = half + (p.x * sr + p.y * cr) * scale;
        if (i) lctx.lineTo(X, Y); else lctx.moveTo(X, Y);
      }
      lctx.globalAlpha = 0.085 + 0.1 * (0.5 + 0.5 * cos(v * 8));
      lctx.stroke();
    }

    for (let k = 0; k < particles.length; k++) {
      const q = particles[k];
      const u = q.u + q.du * t, v = q.v + q.dv * t;
      surface(u, v, t, p);
      const x = p.x + q.amp * sin(t * 0.9 + q.ph), y = p.y + q.amp * cos(t * 0.7 + q.ph);
      const a = q.base * (0.72 + 0.28 * cos(v * 8)) * ridge(x, y, t);
      lctx.globalAlpha = a > 1 ? 1 : a;
      const s = q.size * dot;
      lctx.fillRect(half + (x * cr - y * sr) * scale, half + (x * sr + y * cr) * scale, s, s);
    }
    for (let k = 0; k < haze.length; k++) {
      const h = haze[k];
      surface(h.u + t * 0.01, h.v, t, p);
      const ang = h.ang + h.spin * t;
      const x = p.x + cos(ang) * h.spread, y = p.y + sin(ang) * h.spread;
      lctx.globalAlpha = h.base * (0.55 + 0.45 * sin(t * 0.8 + h.ph));
      const s = h.size * dot;
      lctx.fillRect(half + (x * cr - y * sr) * scale, half + (x * sr + y * cr) * scale, s, s);
    }

    // Teñir la capa con el degradado de marca.
    ctx.globalCompositeOperation = "copy";
    ctx.globalAlpha = 1;
    ctx.drawImage(layer, 0, 0);
    ctx.globalCompositeOperation = "source-in";
    ctx.fillStyle = spectrum;
    ctx.fillRect(0, 0, size, size);
  }


  build();
  resize();
  frame(0);
  document.documentElement.style.setProperty('--chrona-art', 'url(' + canvas.toDataURL() + ')');
})();
