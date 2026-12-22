// A small fluid simulation (stable fluids, WebGL2). Dye red = black ink, dye green = amber.
// Scrolling the hero raises `order` from 0 to 1 and the liquid locks into a grid, cell by cell.

const VERT = `#version 300 es
out vec2 uv;
void main() { uv = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.; gl_Position = vec4(uv * 2. - 1., 0, 1); }`;

const HEAD = `#version 300 es
precision highp float;
in vec2 uv; out vec4 o;
uniform sampler2D a, b; uniform vec2 px; uniform float dt;
`;

const FRAG = {
  splat: `uniform vec2 at; uniform vec3 add; uniform float radius, aspect;
    void main() { vec2 d = uv - at; d.x *= aspect; o = texture(a, uv) + vec4(add * exp(-dot(d, d) / radius), 0); }`,
  // velocity is in screen heights per second; px carries the aspect correction
  advect: `uniform float fade;
    void main() { o = texture(a, uv - dt * texture(b, uv).xy * px) / (1. + fade * dt); }`,
  curl: `void main() {
    float l = texture(a, uv - vec2(px.x, 0)).y, r = texture(a, uv + vec2(px.x, 0)).y;
    float d = texture(a, uv - vec2(0, px.y)).x, u = texture(a, uv + vec2(0, px.y)).x;
    o = vec4(r - l - u + d, 0, 0, 1) * .5; }`,
  swirl: `uniform float force;
    void main() {
    float l = texture(b, uv - vec2(px.x, 0)).x, r = texture(b, uv + vec2(px.x, 0)).x;
    float d = texture(b, uv - vec2(0, px.y)).x, u = texture(b, uv + vec2(0, px.y)).x, c = texture(b, uv).x;
    vec2 f = vec2(abs(u) - abs(d), abs(l) - abs(r)); f *= force * c / (length(f) + 1e-4);
    o = vec4(clamp(texture(a, uv).xy + f * dt, -4., 4.), 0, 1); }`,
  divergence: `void main() {
    float l = texture(a, uv - vec2(px.x, 0)).x, r = texture(a, uv + vec2(px.x, 0)).x;
    float d = texture(a, uv - vec2(0, px.y)).y, u = texture(a, uv + vec2(0, px.y)).y;
    o = vec4(.5 * (r - l + u - d), 0, 0, 1); }`,
  pressure: `void main() {
    float l = texture(a, uv - vec2(px.x, 0)).x, r = texture(a, uv + vec2(px.x, 0)).x;
    float d = texture(a, uv - vec2(0, px.y)).x, u = texture(a, uv + vec2(0, px.y)).x;
    o = vec4((l + r + d + u - texture(b, uv).x) * .25, 0, 0, 1); }`,
  project: `void main() {
    float l = texture(b, uv - vec2(px.x, 0)).x, r = texture(b, uv + vec2(px.x, 0)).x;
    float d = texture(b, uv - vec2(0, px.y)).x, u = texture(b, uv + vec2(0, px.y)).x;
    o = vec4(texture(a, uv).xy - .5 * vec2(r - l, u - d), 0, 1); }`,
  show: `uniform vec2 size; uniform float cell, order; uniform vec4 clear, bar, logo;
    bool within(vec2 p, vec4 r) { return p.x > r.x && p.y > r.y && p.x < r.z && p.y < r.w; }
    float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    vec3 amber(float d) { return exp(-1.15 * (1. - exp(-d)) * vec3(0, .35, 2.3)); }
    void main() {
      vec2 p = vec2(uv.x, 1. - uv.y) * size;
      vec2 id = floor(p / cell), mid = (id + .5) * cell;
      vec2 q = vec2(mid.x, size.y - mid.y) / size;
      float set = step(q.x * .55 + (1. - q.y) * .15 + hash(id) * .3, order * 1.02 - .01);

      vec2 dye = texture(a, set > .5 ? q : uv).xy;
      float black = smoothstep(.3, .42, dye.x);
      vec3 col;
      if (set < .5) {
        col = amber(dye.y * 1.7 * (1. - .85 * smoothstep(.02, .3, dye.x)));  // pale halo where the inks meet
        col = mix(col, vec3(.04, .031, .024), black);
      } else {
        vec2 f = abs(p - mid) / cell * 2.;
        float edge = max(f.x, f.y), soft = 2. / cell;
        bool open = within(mid, clear) || within(mid, bar) || within(mid, logo);
        float am = open ? 0. : .84 * sqrt(clamp(dye.y * 1.1, 0., 1.));
        float bk = open ? 0. : .84 * sqrt(smoothstep(.06, .6, dye.x));
        col = mix(vec3(1), vec3(1, .702, .102), step(.12, am) * smoothstep(am + soft, am, edge));
        col = mix(col, vec3(.04, .031, .024), step(.12, bk) * smoothstep(bk + soft, bk, edge));
      }
      vec2 t = texture(b, vec2(uv.x, 1. - uv.y)).xy;
      float glyph = set > .5 ? t.y : t.x;
      float dark = step(dot(col, vec3(.3, .59, .11)), .4);
      o = vec4(mix(col, dark > .5 ? vec3(1) : vec3(.04, .031, .024), glyph), 1);
    }`,
};

export function startInk(hero, calm) {
  const stage = hero.querySelector('.stage');
  const canvas = hero.querySelector('.ink');
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, powerPreference: 'high-performance' });
  // Without float targets the CSS fallback stays: amber ground, plain headline.
  if (!gl || !(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'))) return;

  const compile = (type, source) => {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
    return shader;
  };
  const vert = compile(gl.VERTEX_SHADER, VERT);
  const programs = Object.fromEntries(Object.entries(FRAG).map(([name, body]) => {
    const program = gl.createProgram();
    gl.attachShader(program, vert);
    gl.attachShader(program, compile(gl.FRAGMENT_SHADER, HEAD + body));
    gl.linkProgram(program);
    const at = {};
    for (let i = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS); i--;) {
      const { name: key } = gl.getActiveUniform(program, i);
      at[key] = gl.getUniformLocation(program, key);
    }
    return [name, { program, at }];
  }));

  function target(w, h) {
    const make = () => {
      const tex = gl.createTexture(), fbo = gl.createFramebuffer();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
      for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
      for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      return { tex, fbo };
    };
    return { w, h, read: make(), write: make() };
  }

  // Draws one pass. Values: texture target, number, or array of 2 to 4 numbers.
  function pass(name, out, values) {
    const { program, at } = programs[name];
    gl.useProgram(program);
    let unit = 0;
    for (const [key, v] of Object.entries(values)) {
      if (v.read || v.tex) {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, v.tex || v.read.tex);
        gl.uniform1i(at[key], unit++);
      } else if (typeof v === 'number') gl.uniform1f(at[key], v);
      else gl[`uniform${v.length}fv`](at[key], v);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, out ? out.write.fbo : null);
    gl.viewport(0, 0, out ? out.w : canvas.width, out ? out.h : canvas.height);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (out) [out.read, out.write] = [out.write, out.read];
  }

  document.documentElement.classList.add('gl');

  /* ---------- text, redrawn from the real DOM so layout stays in CSS ---------- */
  const sheet = document.createElement('canvas');
  const pen = sheet.getContext('2d');
  const text = { tex: gl.createTexture() };
  gl.bindTexture(gl.TEXTURE_2D, text.tex);
  for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
  for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
  const symbol = [...document.querySelectorAll('#wordmark path')].map(p => new Path2D(p.getAttribute('d')));

  let dpr, w, h, aspect, cell, clear, bar, logo, velocity, dye, curl, divergence, pressure;

  function inkText() {
    const box = stage.getBoundingClientRect();
    sheet.width = canvas.width;
    sheet.height = canvas.height;
    pen.scale(dpr, dpr);
    pen.fillRect(0, 0, w, h);
    pen.globalCompositeOperation = 'lighter';
    stage.querySelectorAll('[data-ink]').forEach(el => {
      const r = el.getBoundingClientRect();
      if (!r.width) return; // hidden at this size
      const x = r.left - box.left, y = r.top - box.top;
      pen.fillStyle = { 1: '#f00', 2: '#0f0', 12: '#ff0' }[el.dataset.ink];
      if (el.tagName === 'svg') {
        pen.save();
        pen.translate(x, y);
        pen.scale(r.width / 191.3, r.width / 191.3);
        symbol.forEach(path => pen.fill(path, 'evenodd'));
        pen.restore();
        return;
      }
      const css = getComputedStyle(el);
      pen.font = `${css.fontWeight} ${css.fontSize} ${css.fontFamily}`;
      pen.letterSpacing = css.letterSpacing === 'normal' ? '0px' : css.letterSpacing;
      const m = pen.measureText(el.textContent);
      const base = y + (r.height - m.fontBoundingBoxAscent - m.fontBoundingBoxDescent) / 2 + m.fontBoundingBoxAscent;
      pen.fillText(el.textContent, x, base);
      if (el.matches('a:hover, a:focus-visible')) pen.fillRect(x, base + 5, r.width, 2);
    });
    gl.bindTexture(gl.TEXTURE_2D, text.tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sheet);
    // The grid leaves whole cells empty around anything you need to read.
    const around = (selector, bleed = 0) => {
      const r = stage.querySelector(selector).getBoundingClientRect();
      return [r.left - box.left - cell, r.top - box.top - cell * .5, r.right - box.left + cell * .5, r.bottom - box.top + cell * .5 + bleed].map(v => v * dpr);
    };
    clear = around('.second', h);
    bar = around('nav');
    logo = around('.logo');
  }

  function resize() {
    dpr = Math.min(devicePixelRatio, 2);
    const sameWidth = w === stage.clientWidth;
    w = stage.clientWidth;
    h = stage.clientHeight;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    aspect = w / h;
    cell = Math.max(13, w / 72);
    inkText();
    if (dye && sameWidth) return; // mobile toolbars change only the height: keep the ink
    const fit = n => aspect > 1 ? [Math.round(n * aspect), n] : [n, Math.round(n / aspect)];
    for (const t of [velocity, dye, curl, divergence, pressure]) if (t) for (const s of [t.read, t.write]) {
      gl.deleteTexture(s.tex);
      gl.deleteFramebuffer(s.fbo);
    }
    velocity = target(...fit(144));
    curl = target(...fit(144));
    divergence = target(...fit(144));
    pressure = target(...fit(144));
    dye = target(...fit(w > 760 ? 720 : 512));
    pour();
  }

  /* ---------- simulation ---------- */
  const splat = (out, x, y, add, radius) => pass('splat', out, { a: out, at: [x, y], add, radius, aspect });
  function drop(x, y, vx, vy, black, amber, radius) {
    const m = Math.min(1, aspect); // sizes are in screen heights: shrink them on tall, narrow screens
    splat(velocity, x, y, [vx * m, vy * m, 0], radius * m);
    splat(dye, x, y, [black * m, amber, 0], radius * m);
  }

  function step(dt) {
    const px = [1 / velocity.w, 1 / velocity.h];
    pass('curl', curl, { a: velocity, px });
    pass('swirl', velocity, { a: velocity, b: curl, px, force: 12, dt });
    pass('divergence', divergence, { a: velocity, px });
    for (let i = 0; i < 18; i++) pass('pressure', pressure, { a: pressure, b: divergence, px });
    pass('project', velocity, { a: velocity, b: pressure, px });
    pass('advect', velocity, { a: velocity, b: velocity, px: [1 / aspect, 1], dt, fade: clock < POUR ? .9 : 1.5 });
    pass('advect', dye, { a: dye, b: velocity, px: [1 / aspect, 1], dt, fade: .016 });
  }

  // The opening pour: amber blooms, black runs through it, then the page is yours.
  let clock = 0;
  const POUR = 2.4;
  function pour() {
    clock = 0;
    for (let i = 0; i < (calm ? 220 : 24); i++) { feed(1 / 60); step(1 / 60); } // start mid-pour, never on a blank page
  }
  function feed(dt) {
    clock += dt;
    const n = dt * 60, wide = aspect > 1;
    const X = x => wide ? x : .5 + (x - .72) * 1.5;
    if (clock < POUR) {
      const k = clock / POUR;
      drop(X(.86 - .2 * k), .9 - .16 * Math.sin(k * 6), -.1 * n, .12 * Math.cos(k * 9) * n, 0, .06 * n, .013);
      drop(X(.62 + .12 * k), .98 - .1 * k, .08 * n, -.12 * n, 0, .035 * n, .006);
      drop(X(.97 - .34 * k), .97 - .42 * k + .06 * Math.sin(k * 13), -.17 * n, -.17 * Math.cos(k * 11) * n, .19 * n, 0, .0021);
      if (k > .3) drop(X(.58 + .3 * k), .56 + .14 * Math.sin(k * 8), .13 * n, .16 * Math.cos(k * 10) * n, .16 * n, 0, .0011);
    } else {
      const t = clock * .3; // a slow, wandering drip keeps it alive
      drop(X(.8 + .13 * Math.cos(t * .7)), .74 + .16 * Math.sin(t), -.012 * Math.sin(t * .7) * n, .012 * Math.cos(t) * n, .014 * n, 0, .0016);
    }
  }

  /* ---------- pointer: moving pushes, holding builds pressure ---------- */
  const point = { x: 0, y: 0, dx: 0, dy: 0, held: 0, down: false, seen: false };
  const track = e => {
    const r = stage.getBoundingClientRect();
    const x = (e.clientX - r.left) / w, y = 1 - (e.clientY - r.top) / h;
    if (point.seen) { point.dx += (x - point.x) * aspect; point.dy += y - point.y; }
    Object.assign(point, { x, y, seen: true });
  };
  stage.addEventListener('pointermove', track);
  stage.addEventListener('pointerdown', e => { point.seen = false; track(e); point.down = true; point.held = 0; });
  for (const type of ['pointerup', 'pointercancel', 'pointerleave']) stage.addEventListener(type, () => {
    if (point.down) burst();
    point.down = false;
    point.seen = false;
  });
  stage.addEventListener('contextmenu', e => { if (e.pointerType === 'touch') e.preventDefault(); });

  // Letting go throws the ink outward. The longer the hold, the harder.
  function burst() {
    const power = .5 + Math.min(point.held, 2) * .9;
    for (let i = 0; i < 9; i++) {
      const angle = (i + Math.random()) / 9 * Math.PI * 2, kick = power * (.3 + Math.random() * 1.2);
      const reach = .035 + .02 * Math.min(point.held, 2);
      splat(velocity, point.x + Math.cos(angle) * reach / aspect, point.y + Math.sin(angle) * reach, [Math.cos(angle) * kick, Math.sin(angle) * kick, 0], .0012);
    }
  }

  function press(dt) {
    const speed = Math.hypot(point.dx, point.dy);
    if (speed) {
      const push = Math.min(speed / dt, 3) / speed * .28;
      splat(velocity, point.x, point.y, [point.dx * push, point.dy * push, 0], .0035);
      splat(dye, point.x, point.y, [0, Math.min(speed * 3, .12), 0], .0016);
      point.dx = point.dy = 0;
    }
    if (point.down) {
      point.held += dt;
      splat(dye, point.x, point.y, [dt * 5, 0, 0], .0006 + Math.min(point.held, 2) * .0028);
    }
  }

  /* ---------- frame loop, only while the hero is on screen ---------- */
  let last = 0, running = false;
  function frame(now) {
    if (!running) return;
    const dt = Math.min(Math.max((now - last) / 1000, 1 / 240), 1 / 40);
    last = now;
    if (!calm) feed(dt);
    press(dt);
    if (!calm || point.down || point.seen) step(dt);
    const travel = hero.offsetHeight - h;
    const order = Math.min(1, Math.max(0, (-hero.getBoundingClientRect().top / travel - .06) / .62));
    pass('show', null, { a: dye, b: text, size: [canvas.width, canvas.height], cell: cell * dpr, order, clear, bar, logo });
    requestAnimationFrame(frame);
  }

  resize();
  new ResizeObserver(resize).observe(stage);
  document.fonts.load('500 100px "Host Grotesk"').then(inkText, () => {});
  for (const type of ['mouseover', 'mouseout', 'focusin', 'focusout']) stage.querySelector('nav').addEventListener(type, () => requestAnimationFrame(inkText));
  new IntersectionObserver(([entry]) => {
    if (entry.isIntersecting === running) return;
    running = entry.isIntersecting;
    last = 0;
    if (running) requestAnimationFrame(frame);
  }).observe(stage);
  canvas.addEventListener('webglcontextlost', () => { running = false; document.documentElement.classList.remove('gl'); });
}
