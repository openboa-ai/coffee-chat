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
    vec3 target = (mat4(axisX, axisY, axisZ, offset) * vec4(position, 1.)).xyz;
    float tilt = .83 + cos(seedOffset) * .027 + .024 * sin(uTime * .8);
    vec3 shape = position * vec3(1. + .03 * sin(seedOffset), 1. + .036 * cos(seedOffset), 1.);
    float yaw = -.22 + .08 * sin(uTime * .65);
    vec2 face = vec2(cos(yaw) * shape.x + sin(yaw) * shape.z, shape.y);
    vec2 silhouette = mat2(cos(tilt), sin(tilt), -sin(tilt), cos(tilt)) * face;
    float drift = (1. - uAssembled) * (.12 + grain * .16);
    float dust = 1. + .21 * (1. - smoothstep(.025, .075, grain));
    vec2 jitter = .033 * vec2(sin(seedOffset + grain * 47.), cos(seedOffset - grain * 23.));
    silhouette = silhouette * dust * (1. + drift) + jitter;
    vec3 opening = uOrigin + uScale * vec3(silhouette, shape.z);
    float release = smoothstep(0., 1., uRelease);
    float lift = sin(release * 3.141593);
    vec3 stored = uJar + uJarRadius * position * vec3(1.18, .46, .7);
    opening = mix(stored, opening, release) + lift * uScale * vec3(
      (.12 + grain * .25) * sin(grain * 26. + seedOffset), .29 + grain * .32, sin(seedOffset) * .16);
    vec3 point = mix(opening, target, uExplore);
    float light = clamp(.47 + .68 * shape.y - .4 * shape.x, 0., 1.);
    vec3 lit = mix(vec3(.14, .062, .027), vec3(.64, .37, .20), light);
    float front = smoothstep(-.19, .37, shape.z);
    vec3 roast = mix(tone * .78, mix(tone, vec3(.45, .24, .13), .66), light * (.4 + .6 * front));
    vTone = mix(lit, roast, uExplore);
    vOpacity = mix(mix(.21, .76, smoothstep(-.12, .37, shape.z)), strength * (.55 + .45 * front), uExplore);
  ` : `
    vec3 point = position;
    vTone = base;
    vOpacity = .53 * fade;
  `;
  return new ShaderMaterial({
    uniforms: {
      pixelRatio: { value: pixelRatio }, base: { value: new Color("#7a4831") },
      uOrigin: { value: new Vector3() }, uScale: { value: 1 }, uExplore: { value: 0 },
      uAssembled: { value: 1 }, uTime: { value: 0 }, fade: { value: 1 },
      uJar: { value: new Vector3() }, uJarRadius: { value: 0 }, uRelease: { value: 1 },
    },
    vertexShader: `
      attribute float grain;
      uniform float pixelRatio;
      uniform float fade;
      uniform vec3 base;
      varying float vGrain;
      varying vec3 vTone;
      varying float vOpacity;
      ${instanced ? `
        attribute vec4 axisX, axisY, axisZ, offset;
        attribute vec3 tone;
        attribute float seedOffset, strength;
        uniform vec3 uOrigin, uJar;
        uniform float uScale, uExplore, uAssembled, uTime, uRelease, uJarRadius;
      ` : ""}
      void main() {
        ${placement}
        vGrain = grain;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(point, 1.);
        gl_PointSize = pixelRatio * (0.8 + pow(grain, 2.) * 2.6);
      }
    `,
    fragmentShader: `
      varying float vGrain;
      varying vec3 vTone;
      varying float vOpacity;
      void main() {
        float distance = length(gl_PointCoord - .5);
        float edge = 1. - smoothstep(.24, .49, distance);
        vec3 coffee = mix(vTone, vec3(.40, .21, .105), vGrain * .11);
        gl_FragColor = vec4(coffee, edge * vOpacity * (.42 + .58 * vGrain));
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
  });
}

export function beanCloud(count, pixelRatio) {
  const geometry = new InstancedBufferGeometry();
  const pointsPerBean = Math.max(100, Math.min(9200, Math.ceil(18000 / count)));
  const random = generator(41);
  const positions = new Float32Array(pointsPerBean * 3);
  const grain = new Float32Array(pointsPerBean);
  for (let i = 0; i < pointsPerBean; i++) {
    const latitude = random() * 1.985 - .9925;
    const angle = random() * Math.PI * 2;
    const radius = Math.sqrt(1 - latitude * latitude) * (.86 + random() * .14);
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;
    const fold = .17 * Math.sin(latitude * 3.95) + .032 * Math.sin(latitude * 9);
    const seam = Math.exp(-Math.pow((x - fold) * 11, 2));
    const lip = Math.sign(x - fold) * seam * .045 * Math.max(z, 0);
    positions.set([x * .68 + .045 * latitude * latitude + lip, latitude, z * .42 - .17 * seam], i * 3);
    grain[i] = random() * (1 - .94 * seam);
  }
  geometry.setAttribute("position", new BufferAttribute(positions, 3));
  geometry.setAttribute("grain", new BufferAttribute(grain, 1));
  const transform = ["axisX", "axisY", "axisZ", "offset"].map(name => {
    const attribute = new InstancedBufferAttribute(new Float32Array(count * 4), 4).setUsage(DynamicDrawUsage);
    geometry.setAttribute(name, attribute);
    return attribute;
  });
  const tone = new InstancedBufferAttribute(new Float32Array(count * 3), 3);
  const opacity = new InstancedBufferAttribute(new Float32Array(count), 1);
  geometry.setAttribute("seedOffset", new InstancedBufferAttribute(
    Float32Array.from({ length: count }, (_, index) => index * 2.399), 1,
  ));
  geometry.setAttribute("tone", tone);
  geometry.setAttribute("strength", opacity);
  geometry.instanceCount = count;
  const cloud = new Points(geometry, pigment(pixelRatio, true));
  cloud.frustumCulled = false;
  return {
    cloud,
    setOpening(center, size) {
      cloud.material.uniforms.uOrigin.value.copy(center);
      cloud.material.uniforms.uScale.value = size;
    },
    setRelease(center, radius) {
      cloud.material.uniforms.uJar.value.copy(center);
      cloud.material.uniforms.uJarRadius.value = radius;
    },
    animate(time, explored, assembled, release) {
      cloud.material.uniforms.uTime.value = time;
      cloud.material.uniforms.uExplore.value = explored;
      cloud.material.uniforms.uAssembled.value = assembled;
      cloud.material.uniforms.uRelease.value = release;
    },
    setAppearance(index, color, strength) {
      tone.setXYZ(index, color.r, color.g, color.b);
      tone.needsUpdate = true;
      opacity.setX(index, strength);
      opacity.needsUpdate = true;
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
    fade(value) { object.material.uniforms.fade.value = value; },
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
