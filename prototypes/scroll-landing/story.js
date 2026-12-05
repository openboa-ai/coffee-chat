const stage = document.querySelector('.stage');
const track = document.querySelector('.scroll-track');
const markers = [...track.querySelectorAll('.marker')];
const panels = [...document.querySelectorAll('.panel')];
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

let stops = [];
let targetScene = 0;
let activeScene = -1;

function measure() {
  stops = markers.map(marker => marker.offsetTop);
  updateScroll();
}

function updateScroll() {
  const scroll = Math.max(0, window.scrollY);
  const nextStop = stops.findIndex(stop => stop > scroll);
  if (nextStop === -1) {
    targetScene = stops.length - 1;
  } else {
    const last = nextStop - 1;
    const span = stops[nextStop] - stops[last];
    targetScene = last + (scroll - stops[last]) / Math.max(span, 1);
  }
  const nearest = Math.min(panels.length - 1, Math.max(0, Math.round(targetScene)));
  if (activeScene === nearest) return;
  activeScene = nearest;
  stage.dataset.scene = nearest;
  for (const [index, panel] of panels.entries()) {
    panel.hidden = false;
    panel.classList.toggle('active', index === nearest);
    panel.classList.toggle('waiting', index > nearest);
    panel.setAttribute('aria-hidden', String(index !== nearest));
  }
}

measure();
window.addEventListener('resize', measure);
if (window.gsap && window.ScrollTrigger) {
  window.gsap.registerPlugin(window.ScrollTrigger);
  window.ScrollTrigger.create({
    trigger: track,
    start: 'top top',
    end: 'bottom bottom',
    onUpdate: updateScroll,
    onRefresh: measure,
  });
} else {
  window.addEventListener('scroll', updateScroll, { passive: true });
}

const TAU = 2 * Math.PI;
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

function randomSource(seed) {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function halo(u, v, w, spread, lift = 0) {
  const turn = TAU * u;
  const radius = 1.56 + spread * v;
  const lane = (w - 0.5) * 0.38 * radius;
  return [
    Math.cos(turn) * radius,
    Math.sin(turn) * radius * 0.43 + lane + lift,
    Math.sin(turn) * radius * 0.44 + (v - 0.5) * 0.55,
  ];
}

function bean(u, v, w, texture, scale) {
  const latitude = v * 2 - 1;
  const width = Math.sqrt(1 - latitude * latitude);
  const turn = TAU * u;
  const skin = 0.75 + Math.pow(w, 0.42) * 0.25;
  const grain = (texture - 0.5) * 0.095;
  const x = latitude * 1.77;
  const y = Math.cos(turn) * width * 0.91 * (skin + grain);
  let z = Math.sin(turn) * width * 0.65 * (skin + grain);
  const crease = 0.13 * Math.sin(x * 2.8) + 0.065 * x;
  if (z > 0 && width > 0.12) {
    z -= 0.46 * width * Math.exp(-Math.pow((y - crease) / 0.11, 2));
  }
  return [x * scale, y * scale - Math.abs(latitude) * 0.075, z * scale];
}

function seam(u, v, w, texture, scale) {
  const x = (u * 2 - 1) * 1.61;
  const crown = Math.sqrt(1 - (x / 1.77) ** 2);
  return [
    x * scale,
    (0.13 * Math.sin(x * 2.8) + x * 0.065 + (v - 0.5) * (0.05 + w * 0.12)) * scale,
    (0.56 * crown + (texture - 0.5) * 0.11) * scale,
  ];
}

function exchange(u, v, w, texture, lane) {
  const side = lane > 0.48 ? 1 : -1;
  const centerX = side * 0.93;
  const centerY = side * -0.29 - 0.37;
  const turn = u * TAU - Math.PI;
  if (w < 0.12) {
    const dot = Math.floor(v * 3) - 1;
    const radius = 0.06 * Math.sqrt(texture);
    return [centerX + dot * 0.28 + Math.cos(turn) * radius, centerY + Math.sin(turn) * radius, 0.12];
  }
  const cosine = Math.cos(turn);
  const sine = Math.sin(turn);
  const spread = 0.94 + (v - 0.5) * 0.17;
  const tailDirection = side < 0 ? -2.02 : -1.12;
  const tail = Math.exp(-((turn - tailDirection) ** 2) / 0.018);
  const localX = Math.sign(cosine) * Math.abs(cosine) ** 0.63 * 0.98;
  const localY = Math.sign(sine) * Math.abs(sine) ** 0.63 * 0.62;
  return [
    centerX + localX * spread + side * tail * 0.11,
    centerY + localY * spread - tail * 0.26,
    (texture - 0.5) * 0.28 + side * 0.09,
  ];
}

function embers(u, v, w, texture, lane) {
  if (lane < 0.095) return seam(u, v, w, texture, 0.94);
  if (lane < 0.69) return bean(u, v, w, texture, 0.94);
  const turn = u * TAU + v * 5.5;
  const lift = Math.pow(v, 0.85);
  const radius = (0.29 + w * 1.0) * (1 - lift * 0.52);
  return [
    Math.cos(turn) * radius + (lift - 0.2) * 0.7,
    -0.35 + lift * 2.15 + Math.sin(turn) * 0.26,
    Math.sin(turn) * radius + (texture - 0.5) * 0.44,
  ];
}

function brew(u, v, w, texture, lane) {
  const turn = TAU * u * 2.0 + 11.0 * v;
  if (lane < 0.16) {
    const lift = v * 2.65;
    const width = 0.035 + w * (0.028 + 0.075 * Math.sin(v * Math.PI));
    return [
      -0.27 + Math.sin(lift * 1.7) * 0.22 + Math.sin(turn) * width,
      lift - 0.98,
      -0.03 + Math.cos(turn) * width,
    ];
  }
  const radius = 0.17 + Math.pow(v, 0.59) * 1.71;
  const tilt = Math.pow(v, 1.4) * 0.31;
  return [
    Math.cos(turn) * radius,
    -0.82 + Math.sin(turn) * radius * 0.36 + tilt + (w - 0.5) * 0.095,
    Math.sin(turn) * radius * 0.69 + (texture - 0.5) * 0.18,
  ];
}

function taste(u, v, w, texture, lane) {
  const turn = TAU * u;
  if (lane > 0.77) {
    const height = v * 1.55;
    const bend = Math.sin(height * 3 + w * 1.25);
    return [
      bend * (0.095 + height * 0.22) + (w - 0.5) * height * 0.62,
      0.4 + height,
      (texture - 0.5) * (0.24 + height * 0.58) - 0.17,
    ];
  }
  if (lane > 0.66) {
    const ring = TAU * v;
    const width = 0.12 * Math.cos(ring);
    return [
      1.02 + Math.cos(turn) * (0.51 + width),
      -0.32 + Math.sin(turn) * (0.46 + width),
      Math.sin(ring) * 0.12,
    ];
  }
  if (lane > 0.51) {
    const radius = Math.sqrt(v) * 1.7;
    return [Math.cos(turn) * radius, -1.03 + v * 0.16, Math.sin(turn) * radius];
  }
  if (v < 0.2) {
    const radius = 0.98 * Math.sqrt(w);
    return [Math.cos(turn) * radius, 0.37 + (texture - 0.5) * 0.055, Math.sin(turn) * radius];
  }
  const position = (v - 0.2) / 0.8;
  const radius = 0.61 + Math.sin(position * 1.57) * 0.48 + (w - 0.5) * 0.085;
  return [Math.cos(turn) * radius, position * 1.35 - 0.91, Math.sin(turn) * radius];
}

const vertex = `
  attribute vec3 aExchange;
  attribute vec3 aBean;
  attribute vec3 aRoast;
  attribute vec3 aBrew;
  attribute vec3 aTaste;
  attribute vec3 aGrain;
  uniform float uScene;
  uniform float uTime;
  uniform float uScale;
  uniform float uDpr;
  uniform float uAnimated;
  uniform vec2 uPlacement;
  uniform vec2 uPointer;
  varying float vAlpha;
  varying vec3 vColor;

  mat2 rotate(float radians) {
    float sine = sin(radians);
    float cosine = cos(radians);
    return mat2(cosine, sine, -sine, cosine);
  }

  void main() {
    float scene = clamp(uScene, 0.0, 5.0);
    float beat = min(4.0, floor(scene));
    float phase = scene - beat;
    float fall = 0.20 * (aGrain.x - 0.5) * sin(3.1415926 * phase);
    float blend = smoothstep(0.0, 1.0, clamp(phase + fall, 0.0, 1.0));
    vec3 first = position;
    vec3 second = aExchange;
    if (beat > 3.5) {
      first = aBrew;
      second = aTaste;
    } else if (beat > 2.5) {
      first = aRoast;
      second = aBrew;
    } else if (beat > 1.5) {
      first = aBean;
      second = aRoast;
    } else if (beat > 0.5) {
      first = aExchange;
      second = aBean;
    }
    vec3 point = mix(first, second, blend);
    vec3 flutter = vec3(
      sin(uTime * 1.27 + aGrain.x * 31.0),
      cos(uTime * 1.39 + aGrain.y * 26.0),
      sin(uTime * 1.08 + aGrain.z * 34.0)
    );
    float transition = sin(blend * 3.1415926);
    float dust = smoothstep(0.76, 1.0, aGrain.z);
    float thread = 1.0 - smoothstep(0.067, 0.095, aGrain.z);
    point += flutter * (0.014 + 0.10 * dust + transition * 0.19);
    point.xy *= 1.0 + transition * (0.11 + dust * 0.26);
    float early = 1.0 - smoothstep(0.0, 1.0, scene);
    float warmth = smoothstep(2.1, 3.0, scene) * (1.0 - smoothstep(3.25, 4.1, scene));
    float pour = smoothstep(3.2, 4.0, scene) * (1.0 - smoothstep(4.2, 5.0, scene));
    float settled = smoothstep(4.0, 5.0, scene);
    float exchange = smoothstep(0.2, 0.87, scene) * (1.0 - smoothstep(1.05, 1.74, scene));
    float orbit = (sin(uTime * 0.79) * 0.145 + uPointer.x * 0.18) * (1.0 - 0.61 * exchange);
    float arrival = uAnimated * early * (1.0 - smoothstep(0.0, 1.65, uTime));
    point.xz = rotate(orbit + warmth * 0.19 + pour * uTime * 0.25) * point.xz;
    point.xy = rotate(early * 0.42 + orbit * 0.33 - pour * 0.12 - arrival * 0.37) * point.xy;
    point.yz = rotate(settled * 0.24 + uPointer.y * 0.085) * point.yz;
    point.y += 0.05 * sin(uTime * 1.04 + point.x * 1.25);
    point *= uScale * (1.0 + arrival * 0.27);
    point.xy += uPlacement + uPointer * vec2(0.13, -0.07);
    vec4 view = modelViewMatrix * vec4(point, 1.0);
    gl_Position = projectionMatrix * view;
    gl_PointSize = (0.93 + pow(aGrain.y, 3.65) * 3.78 + transition * 0.67 + thread * 0.28)
      * uDpr * clamp(7.4 / -view.z, 0.68, 1.63);

    float front = smoothstep(-0.65, 1.2, point.z);
    float light = smoothstep(-2.2, 2.3, point.y - point.x * 0.4);
    float shimmer = 0.34 + 0.66 * pow(0.5 + 0.5 * sin(uTime * 2.24 + aGrain.x * 70.0), 4.0);
    float grain = pow(aGrain.y, 1.18);
    float lightDistance = (point.y - point.x * 0.14 - sin(uTime * 1.04) * 0.6) / 0.52;
    float sweep = exp(-lightDistance * lightDistance);
    float distant = smoothstep(0.965, 0.982, aGrain.z);
    vAlpha = clamp((0.30 + grain * 0.48 + front * 0.24) * (0.74 + shimmer * 0.36)
      + 0.18 * transition + 0.17 * thread, 0.0, 0.91) * (1.0 - distant * 0.83);
    vec3 cocoa = mix(vec3(0.11, 0.053, 0.028), vec3(0.48, 0.20, 0.102), light * 0.76);
    vec3 copper = mix(vec3(0.35, 0.117, 0.055), vec3(0.82, 0.40, 0.175), grain * 0.76 + light * 0.18);
    vColor = mix(cocoa, copper, clamp(front * 0.27 + grain * 0.43 + pour * 0.24, 0.0, 1.0));
    vColor = mix(vColor, vec3(0.76, 0.29, 0.10), warmth * (0.27 + shimmer * 0.30));
    vColor = mix(vColor, vec3(0.59, 0.26, 0.105), settled * (0.21 + grain * 0.26));
    vColor = mix(vColor, vec3(0.88, 0.47, 0.25), thread * (0.32 + sweep * 0.27) * (1.0 - exchange * 0.52));
  }
`;

const fragment = `
  varying float vAlpha;
  varying vec3 vColor;
  void main() {
    float radius = length(gl_PointCoord - 0.5) * 2.0;
    float core = 1.0 - smoothstep(0.0, 0.62, radius);
    float halo = 1.0 - smoothstep(0.12, 1.0, radius);
    gl_FragColor = vec4(vColor, (core * 0.78 + halo * 0.32) * vAlpha);
  }
`;

function createField() {
  const THREE = window.THREE;
  if (!THREE) return;
  const canvas = document.querySelector('#particles');
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: false, powerPreference: 'low-power' });
  } catch {
    return;
  }

  const mobile = matchMedia('(max-width: 45rem)');
  const camera = new THREE.PerspectiveCamera(43, 1, 0.1, 25);
  camera.position.z = 7.45;
  const scene = new THREE.Scene();
  const geometry = new THREE.BufferGeometry();
  const count = 16500;
  const shapes = ['position', 'aExchange', 'aBean', 'aRoast', 'aBrew', 'aTaste', 'aGrain'];
  const dimensions = shapes.map(() => new Float32Array(count * 3));
  const random = randomSource(946821);

  for (let index = 0; index < count; index++) {
    const u = random();
    const v = random();
    const w = random();
    const texture = random();
    const lane = random();
    const outside = lane > 0.965;
    const backdrop = [(u - 0.45) * 12, (v - 0.5) * 6.8, -1.4 - w * 2.5];
    const coordinates = outside ? Array(6).fill(backdrop) : [
      lane < 0.095 ? seam(u, v, w, texture, 1.04)
        : lane > 0.77 ? halo(u, v, w, 1.07) : bean(u, v, w, texture, 1.04),
      exchange(u, v, w, texture, lane),
      lane < 0.095 ? seam(u, v, w, texture, 0.98)
        : lane > 0.87 ? halo(u, v, w, 0.33) : bean(u, v, w, texture, 0.98),
      embers(u, v, w, texture, lane),
      brew(u, v, w, texture, lane),
      taste(u, v, w, texture, lane),
    ];
    coordinates.push([u, texture, lane]);
    for (let shape = 0; shape < shapes.length; shape++) {
      dimensions[shape].set(coordinates[shape], index * 3);
    }
  }

  for (const [index, shape] of shapes.entries()) {
    geometry.setAttribute(shape, new THREE.BufferAttribute(dimensions[index], 3));
  }

  const uniforms = {
    uScene: { value: 0 },
    uTime: { value: 0 },
    uDpr: { value: 1 },
    uScale: { value: 1 },
    uAnimated: { value: 1 },
    uPlacement: { value: new THREE.Vector2() },
    uPointer: { value: new THREE.Vector2() },
  };
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: vertex,
    fragmentShader: fragment,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  const field = new THREE.Points(geometry, material);
  field.frustumCulled = false;
  scene.add(field);

  function size() {
    const width = stage.clientWidth;
    const height = stage.clientHeight;
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    const dpr = Math.min(devicePixelRatio, mobile.matches ? 1.4 : 1.65);
    renderer.setPixelRatio(dpr);
    renderer.setSize(width, height, false);
    uniforms.uDpr.value = dpr;
    uniforms.uScale.value = mobile.matches ? clamp(width / height * 1.43, 0.54, 0.98) : 1.26;
    uniforms.uPlacement.value.set(0, mobile.matches ? 0.83 : 0.96);
    geometry.setDrawRange(0, mobile.matches ? 12500 : count);
  }

  const pointer = new THREE.Vector2();
  window.addEventListener('pointermove', event => {
    if (event.pointerType === 'mouse' && !reducedMotion.matches) {
      pointer.set(event.clientX / stage.clientWidth * 2 - 1, event.clientY / stage.clientHeight * 2 - 1);
    }
  }, { passive: true });
  window.addEventListener('resize', size);
  size();

  let previous = 0;
  let frame = 0;
  let onScreen = true;
  function render(now) {
    const elapsed = previous ? Math.min((now - previous) / 1000, 0.05) : 0.016;
    previous = now;
    uniforms.uAnimated.value = reducedMotion.matches ? 0 : 1;
    if (reducedMotion.matches) {
      uniforms.uScene.value = activeScene;
      uniforms.uTime.value = 0;
      uniforms.uPointer.value.set(0, 0);
    } else {
      uniforms.uScene.value += (targetScene - uniforms.uScene.value) * (1 - Math.exp(-elapsed * 14));
      uniforms.uTime.value += elapsed;
      uniforms.uPointer.value.lerp(pointer, 1 - Math.exp(-elapsed * 4));
    }
    renderer.render(scene, camera);
  }
  function animate(now) {
    render(now);
    frame = requestAnimationFrame(animate);
  }
  function updateLoop() {
    cancelAnimationFrame(frame);
    previous = 0;
    if (document.hidden || !onScreen) return;
    if (reducedMotion.matches) render(performance.now());
    else frame = requestAnimationFrame(animate);
  }

  document.addEventListener('visibilitychange', updateLoop);
  reducedMotion.addEventListener('change', updateLoop);
  if ('IntersectionObserver' in window) {
    const visibility = new IntersectionObserver(([entry]) => {
      onScreen = entry.isIntersecting;
      updateLoop();
    });
    visibility.observe(stage);
  }
  window.addEventListener('scroll', () => {
    if (reducedMotion.matches && onScreen && !document.hidden) requestAnimationFrame(() => render(performance.now()));
  }, { passive: true });
  window.addEventListener('resize', () => {
    if (reducedMotion.matches && onScreen && !document.hidden) render(performance.now());
  });
  updateLoop();
}

createField();

const replay = document.querySelector('#codex-demo');
const replayStage = replay.querySelector('.replay-stage');
const replayMarkers = [...replay.querySelectorAll('.replay-track > span')];
const replayCaptions = [...replay.querySelectorAll('.replay-caption')];
const chat = replay.querySelector('.codex-chat');
const transcript = chat.querySelector('.codex-transcript');
const turns = [...transcript.querySelectorAll('.codex-turn')];
const typingIndicator = chat.querySelector('.codex-typing');
const replaySkill = replay.querySelector('#replay-skill');
const roastBeat = replayMarkers.findIndex(marker => marker.id === 'bean-demo');
const replayBeats = [
  [
    { delay: 0, turn: 0 },
  ],
  [
    { delay: 0, typing: true },
    { delay: 520, turn: 1 },
    { delay: 830, typing: true },
    { delay: 1380, turn: 2 },
  ],
  [
    { delay: 0, turn: 3 },
    { delay: 360, typing: true },
    { delay: 1150, turn: 4 },
  ],
  [
    { delay: 0, turn: 5 },
    { delay: 360, typing: true },
    { delay: 1040, turn: 6 },
  ],
];
const endingTurns = replayBeats.map(beat => beat.at(-1).turn);
const pendingEvents = [];
let replayFrame = 0;
let activeBeat = -1;
let visibleTurn = -1;

function followConversation() {
  const latest = turns[visibleTurn];
  const chatBottom = chat.clientHeight - (typingIndicator.hidden ? 24 : 51);
  const bottom = latest ? latest.offsetTop + latest.offsetHeight : 0;
  const offset = Math.min(chat.clientHeight * 0.32, chatBottom - bottom);
  transcript.style.setProperty('--replay-y', offset + 'px');
}

function showConversation(turn, { typing = false, animate = false } = {}) {
  if (turn !== visibleTurn) {
    for (const [index, message] of turns.entries()) {
      message.setAttribute('aria-hidden', String(index > turn));
      message.classList.toggle('is-arriving', animate && index === turn && turn > visibleTurn);
    }
    visibleTurn = turn;
  }
  replay.dataset.turn = String(turn);
  transcript.classList.toggle('is-following', animate);
  typingIndicator.hidden = !typing;
  followConversation();
}

function clearReplayEvents() {
  for (const timer of pendingEvents) clearTimeout(timer);
  pendingEvents.length = 0;
}

function playReplayBeat(beat) {
  clearReplayEvents();
  const rewinding = beat < activeBeat;
  activeBeat = beat;
  replay.dataset.beat = String(beat);
  const experience = beat >= roastBeat ? 'roast' : 'brew';
  replaySkill.textContent = experience === 'roast' ? 'Roast' : 'Brew';
  for (const caption of replayCaptions) {
    const current = caption.dataset.experience === experience;
    caption.setAttribute('aria-hidden', String(!current));
    caption.classList.toggle('is-current', current);
  }

  if (beat < 0 || rewinding || reducedMotion.matches) {
    showConversation(endingTurns[beat] ?? -1);
    return;
  }

  // Catch up the history when a scroll crosses multiple beats, then play the current exchange.
  showConversation(endingTurns[beat - 1] ?? -1);
  for (const { delay, turn, typing } of replayBeats[beat]) {
    const arrive = () => showConversation(turn ?? visibleTurn, { typing, animate: true });
    if (delay === 0) arrive();
    else pendingEvents.push(setTimeout(arrive, delay));
  }
}

function renderReplay() {
  replayFrame = 0;
  const entry = replayMarkers[0].getBoundingClientRect().top;
  let current = -1;
  if (entry <= replayStage.clientHeight * 0.32) {
    current = Math.max(0, replayMarkers.findLastIndex(marker => marker.getBoundingClientRect().top <= 1));
  }
  if (current !== activeBeat) playReplayBeat(current);
}

function scheduleReplay() {
  if (!replayFrame) replayFrame = requestAnimationFrame(renderReplay);
}

for (const message of turns) message.setAttribute('aria-hidden', 'true');
replayCaptions[1].setAttribute('aria-hidden', 'true');
replay.dataset.ready = '';

const replayResize = new ResizeObserver(followConversation);
replayResize.observe(chat);
replayResize.observe(transcript);
window.addEventListener('scroll', scheduleReplay, { passive: true });
window.addEventListener('resize', scheduleReplay);
window.addEventListener('load', scheduleReplay);
reducedMotion.addEventListener('change', () => {
  clearReplayEvents();
  showConversation(endingTurns[activeBeat] ?? -1);
});
scheduleReplay();

const knowledgeScene = document.querySelector('#knowledge-demo');
knowledgeScene.dataset.reveal = 'waiting';
const knowledgeEntrance = new IntersectionObserver(([entry], observer) => {
  if (entry.isIntersecting) {
    knowledgeScene.dataset.reveal = 'visible';
    observer.disconnect();
  }
}, { threshold: 0.24 });
knowledgeEntrance.observe(knowledgeScene);
