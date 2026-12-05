import {
  BufferAttribute, BufferGeometry, Color, DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry,
  Points, ShaderMaterial, Vector3,
} from "./vendor/three.js";

function generator(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function pigment(pixelRatio, instanced) {
  const placement = instanced ? `
    vec3 point = (mat4(axisX, axisY, axisZ, offset) * vec4(position, 1.)).xyz;
    vTone = tone;
  ` : `
    vec3 point = position;
    vTone = base;
  `;
  return new ShaderMaterial({
    uniforms: { pixelRatio: { value: pixelRatio }, base: { value: new Color("#7a4831") } },
    vertexShader: `
      attribute float grain;
      uniform float pixelRatio;
      uniform vec3 base;
      varying float vGrain;
      varying vec3 vTone;
      ${instanced ? "attribute vec4 axisX, axisY, axisZ, offset; attribute vec3 tone;" : ""}
      void main() {
        ${placement}
        vGrain = grain;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(point, 1.);
        gl_PointSize = pixelRatio * (0.7 + pow(grain, 2.) * 3.0);
      }
    `,
    fragmentShader: `
      varying float vGrain;
      varying vec3 vTone;
      void main() {
        float distance = length(gl_PointCoord - .5);
        float edge = 1. - smoothstep(.24, .49, distance);
        vec3 coffee = mix(vTone, vec3(.46, .25, .14), vGrain * .32);
        gl_FragColor = vec4(coffee, edge * (.42 + .55 * vGrain));
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
  });
}

export function beanCloud(count, pixelRatio) {
  const geometry = new InstancedBufferGeometry();
  const pointsPerBean = Math.max(100, Math.min(2500, Math.floor(68000 / count)));
  const random = generator(41);
  const positions = new Float32Array(pointsPerBean * 3);
  const grain = new Float32Array(pointsPerBean);
  for (let i = 0; i < pointsPerBean; i++) {
    const latitude = random() * 2 - 1;
    const angle = random() * Math.PI * 2;
    const radius = Math.sqrt(1 - latitude * latitude) * (.79 + random() * .21);
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;
    const seam = Math.exp(-Math.pow((x - .14 * Math.sin(latitude * 3.5)) * 11, 2)) * Math.max(z, 0);
    positions.set([x * .69 + .06 * latitude * latitude, latitude, z * .43 - .16 * seam], i * 3);
    grain[i] = random() * (1 - .85 * seam);
  }
  geometry.setAttribute("position", new BufferAttribute(positions, 3));
  geometry.setAttribute("grain", new BufferAttribute(grain, 1));
  const transform = ["axisX", "axisY", "axisZ", "offset"].map(name => {
    const attribute = new InstancedBufferAttribute(new Float32Array(count * 4), 4).setUsage(DynamicDrawUsage);
    geometry.setAttribute(name, attribute);
    return attribute;
  });
  const tone = new InstancedBufferAttribute(new Float32Array(count * 3), 3);
  geometry.setAttribute("tone", tone);
  geometry.instanceCount = count;
  const cloud = new Points(geometry, pigment(pixelRatio, true));
  cloud.frustumCulled = false;
  return {
    cloud,
    setTone(index, color) {
      tone.setXYZ(index, color.r, color.g, color.b);
      tone.needsUpdate = true;
    },
    setMatrix(index, matrix) {
      const m = matrix.elements;
      transform.forEach((column, i) => column.setXYZW(index, m[i * 4], m[i * 4 + 1], m[i * 4 + 2], m[i * 4 + 3]));
    },
    update() { transform.forEach(attribute => { attribute.needsUpdate = true; }); },
  };
}

export function brewParticles(total, pixelRatio, seed) {
  const geometry = new BufferGeometry();
  const random = generator(seed);
  const samples = [];
  const grain = new Float32Array(total);
  const positions = new BufferAttribute(new Float32Array(total * 3), 3).setUsage(DynamicDrawUsage);
  for (let i = 0; i < total; i++) {
    samples.push({ t: (i + random()) / total, spread: (random() - .5) * 2, drift: random() - .5 });
    grain[i] = random();
  }
  geometry.setAttribute("grain", new BufferAttribute(grain, 1));
  geometry.setAttribute("position", positions);
  const object = new Points(geometry, pigment(pixelRatio, false));
  object.frustumCulled = false;
  object.visible = false;
  const drift = new Vector3();
  const point = new Vector3();
  let curve;
  let radius;

  return {
    object,
    set(path, width) {
      curve = path;
      radius = width;
      object.visible = Boolean(curve);
    },
    draw(time) {
      if (!curve) return;
      for (let i = 0; i < total; i++) {
        const seed = samples[i];
        const t = (seed.t + time * (.18 + seed.drift * .11)) % 1;
        curve.getPoint(t, point);
        curve.getTangent(t, drift);
        const spread = seed.spread * radius * (.26 + Math.sin(Math.PI * t) * .8);
        positions.setXYZ(i, point.x - drift.y * spread, point.y + drift.x * spread, point.z + seed.drift * .3);
      }
      positions.needsUpdate = true;
    },
  };
}
