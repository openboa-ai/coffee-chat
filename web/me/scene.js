import {
  AmbientLight, BufferAttribute, BufferGeometry, CanvasTexture, Color, CubicBezierCurve3, DirectionalLight,
  DynamicDrawUsage, InstancedMesh, Line, LineBasicMaterial, Mesh, MeshBasicMaterial,
  MeshStandardMaterial, Object3D, OrthographicCamera, PlaneGeometry, Raycaster,
  Scene, SphereGeometry, Vector2, Vector3, WebGLRenderer,
} from "./vendor/three.js";
import { beanCloud, brewParticles } from "./particles.js";

const goldenAngle = Math.PI * (3 - Math.sqrt(5));
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

function beanGeometry() {
  const geometry = new SphereGeometry(1, 32, 24);
  const positions = geometry.attributes.position;
  const colors = new Float32Array(positions.count * 3);
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i);
    const y = positions.getY(i);
    const z = positions.getZ(i);
    const seam = Math.exp(-Math.pow((x - .14 * Math.sin(y * 3.5)) * 11, 2)) * Math.max(z, 0);
    positions.setXYZ(i, x * .69 + .06 * y * y, y, z * .43 - seam * .15);
    const grain = Math.sin(x * 69 + y * 18) * Math.sin(y * 56 - z * 17) * .065;
    const shade = .98 - seam * .62 + grain;
    colors.set([shade, shade, shade], i * 3);
  }
  geometry.setAttribute("color", new BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return geometry;
}

function dynamicGeometry(count) {
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(count * 3), 3).setUsage(DynamicDrawUsage));
  return geometry;
}

function drawLine(geometry, points) {
  const positions = geometry.attributes.position;
  for (let i = 0; i < points.length; i++) positions.setXYZ(i, points[i].x, points[i].y, points[i].z);
  positions.needsUpdate = true;
}

function groundShadow() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext("2d");
  const gradient = ctx.createRadialGradient(64, 64, 2, 64, 64, 63);
  gradient.addColorStop(0, "rgba(79, 52, 37, 0.23)");
  gradient.addColorStop(.46, "rgba(79, 52, 37, 0.12)");
  gradient.addColorStop(1, "rgba(79, 52, 37, 0)");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 128, 128);
  return new Mesh(new PlaneGeometry(1, 1), new MeshBasicMaterial({
    map: new CanvasTexture(canvas), transparent: true, depthWrite: false,
  }));
}

export function mountScene({ host, target, panel, linkList, beans, onSelect, onAvailability, tooltip }) {
  const renderer = new WebGLRenderer({ antialias: true, alpha: true, powerPreference: "low-power" });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.6));
  const canvas = renderer.domElement;
  host.append(canvas);

  const world = new Scene();
  const camera = new OrthographicCamera(-7, 7, 5, -5, .1, 70);
  camera.position.z = 24;
  camera.updateMatrixWorld();
  world.add(new AmbientLight(0xfff2e5, 1.5));
  const key = new DirectionalLight(0xfff6ed, 2.2);
  key.position.set(-4, 6, 8);
  const rim = new DirectionalLight(0xf3cfb2, 1.55);
  rim.position.set(5, -1, 1);
  world.add(key, rim);

  const mesh = new InstancedMesh(beanGeometry(), new MeshStandardMaterial({
    vertexColors: true, roughness: .69, metalness: .03,
  }), beans.length);
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.material.visible = false;
  world.add(mesh);
  const particles = beanCloud(beans.length, renderer.getPixelRatio());
  world.add(particles.cloud);
  const shadow = groundShadow();
  world.add(shadow);
  const brewObjects = Array.from({ length: 12 }, () => {
    const object = new Mesh(new SphereGeometry(1, 18, 12), new MeshStandardMaterial({ roughness: .31 }));
    object.visible = false;
    world.add(object);
    return object;
  });
  const indexFor = new Map(beans.map((bean, index) => [bean.id, index]));
  const positions = beans.map(() => new Vector3());
  const goals = beans.map(() => new Vector3());
  const scales = beans.map(() => 0);
  const intendedScales = beans.map(() => 0);
  const node = new Object3D();
  const shades = {
    normal: new Color(0x482819), selected: new Color(0x482010),
    connected: new Color(0x64402c), distant: new Color(0xc7b3a2),
  };
  const relations = Array.from({ length: 6 }, () => {
    const line = new Line(dynamicGeometry(2), new LineBasicMaterial({
      color: 0x95705b, transparent: true, opacity: .55, depthWrite: false,
    }));
    line.frustumCulled = false;
    world.add(line);
    return line;
  });

  const flowPaths = Array.from({ length: 9 }, (_, index) => {
    const particles = brewParticles(index === 0 ? 840 : 270, renderer.getPixelRatio(), index + 72);
    world.add(particles.object);
    return particles;
  });
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const hit = new Raycaster();
  const pointer = new Vector2();
  let selected = -1;
  let related = [];
  let bounds;
  let center = new Vector3();
  let density = 1;
  let packing = 1;
  let frame;
  let dirty = true;
  let contextLost = false;
  let disposed = false;
  let lastTime;
  let elapsed = 0;
  let lean = 0;
  let initialized = false;

  function worldPosition(x, y, z = 0) {
    return new Vector3(
      ((x - bounds.left) / bounds.width - .5) * (camera.right - camera.left),
      (.5 - (y - bounds.top) / bounds.height) * (camera.top - camera.bottom),
      z,
    );
  }

  function setGoals() {
    for (let index = 0; index < beans.length; index++) {
      const angle = index * goldenAngle;
      const goal = goals[index];
      let size = .72;
      if (selected === -1) {
        const radius = beans.length === 1 ? 0 : Math.sqrt((index + .38) / beans.length);
        const scatter = Math.min(3.15, .7 + Math.sqrt(beans.length) * .64) * packing;
        goal.set(
          Math.cos(angle) * radius * scatter,
          Math.sin(angle) * radius * scatter * .42,
          Math.cos(angle * 1.95) * Math.min(2.1, scatter) * .72,
        );
        size = beans.length === 1 ? 1.39 : Math.min(.97, 1.48 / beans.length ** .19);
      } else if (index === selected) {
        goal.set(0, 0, 1.4);
        size = 1.17;
      } else if (related.includes(index)) {
        const arc = related.indexOf(index) * 2 * Math.PI / related.length + .36;
        goal.set(Math.cos(arc) * 2.65 * packing, Math.sin(arc) * 2.06 * packing, .1);
      } else {
        const radius = (2.85 + (index % 4) * .18) * packing;
        goal.set(Math.cos(angle) * radius, Math.sin(angle) * radius * .72, -.9 - (index % 3) * .28);
        size = Math.min(.46, 1.35 / Math.sqrt(beans.length));
      }
      goal.multiplyScalar(density).add(center);
      intendedScales[index] = size * density;
      const shade = index === selected ? shades.selected : selected < 0 ? shades.normal
        : related.includes(index) ? shades.connected : shades.distant;
      particles.setTone(index, shade);
    }
  }

  function layout() {
    if (disposed) return;
    bounds = host.getBoundingClientRect();
    if (bounds.width === 0 || bounds.height === 0) return;
    const aspect = bounds.width / bounds.height;
    camera.left = -5 * aspect;
    camera.right = 5 * aspect;
    camera.updateProjectionMatrix();
    renderer.setSize(bounds.width, bounds.height, false);

    const area = target.getBoundingClientRect();
    const areaX = area.left + area.width * .47;
    const areaY = area.top + area.height * .51;
    center = worldPosition(areaX, areaY);
    density = 10 * clamp(Math.min(area.width / 450, area.height / 310), .48, 1.4)
      * (area.width < 420 ? 41 : 53) / bounds.height;
    packing = area.width < 420 ? .84 : 1;
    shadow.position.copy(center).add(new Vector3(0, -.87 * density, -2));
    shadow.scale.set((beans.length === 1 ? 2.1 : Math.min(7, Math.sqrt(beans.length) * 1.85)) * density, 1.65 * density, 1);
    setGoals();

    const rail = panel.getBoundingClientRect();
    const list = linkList.getBoundingClientRect();
    const mobile = rail.top > area.bottom - 12;
    const visibleDots = [...linkList.querySelectorAll(".brew-dot")].filter(dot => {
      const y = dot.getBoundingClientRect().top;
      return y >= list.top && y < list.bottom;
    });
    const shown = visibleDots.slice(0, brewObjects.length);
    brewObjects.forEach((object, index) => {
      const dot = shown[index];
      object.visible = Boolean(dot);
      if (!dot) return;
      const rect = dot.getBoundingClientRect();
      const unit = 10 / bounds.height;
      object.position.copy(worldPosition(rect.left + rect.width / 2, rect.top + rect.height / 2, -.9));
      object.scale.set(unit * 7, unit * 8.5, unit * 5);
      object.rotation.z = -.34;
      object.material.color.set(dot.classList.contains("active") ? 0x8c502b : 0xb1a095);
    });
    const active = shown.filter(dot => dot.classList.contains("active"));
    flowPaths.forEach(path => path.set(null, 0));
    host.dataset.activeStreams = String(Math.min(active.length, flowPaths.length));
    if (active.length) {
      const brewY = Math.min(area.bottom - 33, areaY + area.height * .16);
      const start = worldPosition(areaX + area.width * .08, areaY + area.height * .105, -1.7);
      const endpoints = active.slice(0, flowPaths.length).map(dot => dot.getBoundingClientRect());
      const closest = endpoints.reduce((first, next) => (
        Math.abs(first.top - brewY) <= Math.abs(next.top - brewY) ? first : next
      ));
      const endpoint = rect => worldPosition(rect.left + rect.width / 2, rect.top + rect.height / 2, -1.5);
      const end = endpoint(closest);
      const fall = worldPosition(areaX + area.width * .09, areaY + area.height * .27, -1.7);
      const sweep = worldPosition(rail.left - Math.min(160, area.width * .22), mobile ? rail.top - 28 : brewY + 9, -1.7);
      const trunk = new CubicBezierCurve3(start, fall, sweep, end);
      flowPaths[0].set(trunk, .36 * density);

      endpoints.filter(rect => rect !== closest).forEach((dot, index) => {
        const target = endpoint(dot);
        const source = trunk.getPoint(.67);
        const first = trunk.getPoint(.79);
        const second = source.clone().lerp(target, .78);
        if (mobile) second.x = target.x;
        else second.y = target.y;
        flowPaths[index + 1].set(new CubicBezierCurve3(source, first, second, target), .21 * density);
      });
    }
    dirty = true;
  }

  function focus(id, ids = []) {
    selected = indexFor.get(id) ?? -1;
    related = ids.map(link => indexFor.get(link)).filter(index => index !== undefined);
    host.dataset.pose = selected < 0 ? "pile" : "graph";
    shadow.material.opacity = selected < 0 ? 1 : .34;
    tooltip.hidden = true;
    if (bounds?.width) setGoals();
    dirty = true;
  }

  function animate(now) {
    if (disposed || contextLost) return;
    frame = requestAnimationFrame(animate);
    if (document.hidden) {
      lastTime = now;
      return;
    }
    const dt = Math.min((now - (lastTime ?? now)) / 1000, .045);
    lastTime = now;
    if (!bounds?.width || (reducedMotion.matches && !dirty)) return;
    elapsed += dt;
    const mix = reducedMotion.matches || !initialized ? 1 : 1 - Math.exp(-9 * dt);
    for (let i = 0; i < beans.length; i++) {
      positions[i].lerp(goals[i], mix);
      scales[i] += (intendedScales[i] - scales[i]) * mix;
      node.position.copy(positions[i]);
      const angle = i * goldenAngle;
      if (selected < 0 && !reducedMotion.matches) {
        const offsetX = node.position.x - center.x;
        const offsetZ = node.position.z - center.z;
        const yaw = .19 * Math.sin(elapsed * .52) + lean;
        node.position.x = center.x + Math.cos(yaw) * offsetX + Math.sin(yaw) * offsetZ;
        node.position.z = center.z + Math.cos(yaw) * offsetZ - Math.sin(yaw) * offsetX;
      }
      node.rotation.set(.6 * Math.cos(angle), -.24 + Math.sin(angle) * .47 + lean,
        .84 + Math.sin(angle * .83) * .8);
      node.scale.setScalar(scales[i]);
      node.updateMatrix();
      mesh.setMatrixAt(i, node.matrix);
      particles.setMatrix(i, node.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
    particles.update();
    relations.forEach((line, index) => {
      const to = related[index];
      line.visible = selected >= 0 && to !== undefined;
      if (line.visible) drawLine(line.geometry, [positions[selected], positions[to]]);
    });
    flowPaths.forEach(path => path.draw(reducedMotion.matches ? 0 : elapsed));
    initialized = true;
    dirty = false;
    renderer.render(world, camera);
  }

  function pick(event) {
    if (!bounds?.width || !initialized || contextLost) return undefined;
    mesh.computeBoundingSphere();
    pointer.set(
      ((event.clientX - bounds.left) / bounds.width) * 2 - 1,
      1 - ((event.clientY - bounds.top) / bounds.height) * 2,
    );
    hit.setFromCamera(pointer, camera);
    return hit.intersectObject(mesh, false)[0]?.instanceId;
  }

  function move(event) {
    const index = pick(event);
    const area = target.getBoundingClientRect();
    lean = reducedMotion.matches ? 0 : ((event.clientX - area.left) / area.width - .5) * .24;
    target.style.cursor = index === undefined ? "" : "pointer";
    tooltip.hidden = index === undefined;
    if (index === undefined) return;
    tooltip.textContent = beans[index].title;
    tooltip.style.left = clamp(event.clientX - area.left, 65, area.width - 65) + "px";
    tooltip.style.top = Math.max(42, event.clientY - area.top) + "px";
  }

  function leave() {
    lean = 0;
    tooltip.hidden = true;
    target.style.cursor = "";
  }

  function click(event) {
    const index = pick(event);
    if (index !== undefined) onSelect(beans[index].id);
  }

  function lost(event) {
    event.preventDefault();
    contextLost = true;
    cancelAnimationFrame(frame);
    canvas.hidden = true;
    onAvailability(false);
  }

  function restored() {
    if (disposed) return;
    contextLost = false;
    canvas.hidden = false;
    onAvailability(true);
    layout();
    frame = requestAnimationFrame(animate);
  }

  // Report availability after attaching the scene so it shares the layout with the HTML controls.
  onAvailability(true);
  focus();
  layout();
  const resize = new ResizeObserver(layout);
  resize.observe(host);
  resize.observe(target);
  resize.observe(linkList);
  const motionPreferenceChanged = () => { dirty = true; };
  reducedMotion.addEventListener("change", motionPreferenceChanged);
  linkList.addEventListener("scroll", layout, { passive: true });
  target.addEventListener("pointermove", move);
  target.addEventListener("pointerleave", leave);
  target.addEventListener("click", click);
  canvas.addEventListener("webglcontextlost", lost);
  canvas.addEventListener("webglcontextrestored", restored);
  frame = requestAnimationFrame(animate);

  return {
    focus, layout,
    dispose() {
      disposed = true;
      cancelAnimationFrame(frame);
      resize.disconnect();
      linkList.removeEventListener("scroll", layout);
      reducedMotion.removeEventListener("change", motionPreferenceChanged);
      target.removeEventListener("pointermove", move);
      target.removeEventListener("pointerleave", leave);
      target.removeEventListener("click", click);
      canvas.removeEventListener("webglcontextlost", lost);
      canvas.removeEventListener("webglcontextrestored", restored);
      for (const object of [mesh, particles.cloud, ...brewObjects, ...relations, ...flowPaths.map(flow => flow.object)]) {
        object.geometry.dispose();
        object.material.dispose();
      }
      shadow.geometry.dispose();
      shadow.material.map.dispose();
      shadow.material.dispose();
      renderer.dispose();
      canvas.remove();
      leave();
    },
  };
}
