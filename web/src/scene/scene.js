import {
  BufferAttribute, BufferGeometry, CanvasTexture, Color, CubicBezierCurve3,
  DynamicDrawUsage, InstancedMesh, Line, LineBasicMaterial, Mesh, MeshBasicMaterial,
  Object3D, OrthographicCamera, PlaneGeometry, Raycaster, Scene, SphereGeometry,
  SRGBColorSpace, Texture, Vector2, Vector3, WebGLRenderer,
} from "three";
import { beanCloud, brewParticles } from "./particles.js";

const goldenAngle = Math.PI * (3 - Math.sqrt(5));
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

function beanGeometry() {
  const geometry = new SphereGeometry(1, 32, 24);
  const positions = geometry.attributes.position;
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i);
    const y = positions.getY(i);
    const z = positions.getZ(i);
    const seam = Math.exp(-Math.pow((x - .14 * Math.sin(y * 3.5)) * 11, 2)) * Math.max(z, 0);
    positions.setXYZ(i, x * .69 + .06 * y * y, y, z * .43 - seam * .15);
  }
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

export function mountScene({ host, jar, target, activeBrews, labelList, onSelect, onExplore, onAvailability, onEntered }) {
  const renderer = new WebGLRenderer({ antialias: true, alpha: true, powerPreference: "low-power" });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.6));
  const canvas = renderer.domElement;
  host.append(canvas);

  const world = new Scene();
  const camera = new OrthographicCamera(-7, 7, 5, -5, .1, 70);
  camera.position.z = 24;
  camera.updateMatrixWorld();
  const jarTexture = new Texture(jar);
  jarTexture.colorSpace = SRGBColorSpace;
  const vessel = new Mesh(new PlaneGeometry(1, 1), new MeshBasicMaterial({
    map: jarTexture, transparent: true, opacity: 1, depthWrite: false,
  }));
  vessel.visible = false;
  vessel.renderOrder = 2;
  world.add(vessel);
  const jarRest = new Vector3();
  const labels = labelList.children;
  const shadow = groundShadow();
  shadow.visible = false;
  world.add(shadow);
  let mesh;
  let particles;
  let beans = [];
  const indexFor = new Map();
  let positions = [];
  let goals = [];
  let scales = [];
  let intendedScales = [];
  const node = new Object3D();
  const edgeStart = new Vector3();
  const edgeEnd = new Vector3();
  const shades = {
    normal: new Color(0x482819), selected: new Color(0x482010),
    connected: new Color(0x64402c), distant: new Color(0xc7b3a2),
  };
  const relations = Array.from({ length: 6 }, () => {
    const line = new Line(dynamicGeometry(2), new LineBasicMaterial({
      color: 0xa8836c, transparent: true, opacity: .52, depthWrite: false,
    }));
    line.frustumCulled = false;
    line.visible = false;
    world.add(line);
    return line;
  });

  const flow = brewParticles(770, renderer.getPixelRatio(), 72);
  world.add(flow.object);
  const branches = Array.from({ length: 7 }, (_, index) => {
    const branch = brewParticles(180, renderer.getPixelRatio(), 104 + index);
    world.add(branch.object);
    return branch;
  });
  const streams = [flow, ...branches];
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const hit = new Raycaster();
  const pointer = new Vector2();
  let selected = -1;
  let hovered = -1;
  let browsing = false;
  let unfolded = 0;
  let related = [];
  let bounds;
  let area;
  let center = new Vector3();
  let openingRadius = 0;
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
  let pending = false;
  let poised = 0;
  let opened = false;
  let releasing = false;
  let jarLoaded = false;

  function worldPosition(x, y, z = 0) {
    return new Vector3(
      ((x - bounds.left) / bounds.width - .5) * (camera.right - camera.left),
      (.5 - (y - bounds.top) / bounds.height) * (camera.top - camera.bottom),
      z,
    );
  }

  function setGoals() {
    const count = beans.length;
    const spread = clamp((area.width - 115) / 630, .52, 1.2);
    for (let index = 0; index < beans.length; index++) {
      const angle = index * goldenAngle;
      const goal = goals[index];
      let size = .72;
      if (selected === -1) {
        if (count === 1) {
          goal.set(0, 0, 0);
          size = 1.37;
        } else if (count <= 9) {
          if (count >= 3 && index === 0) {
            goal.set(0, -.37, .4);
            size = 1.14;
          } else {
            const ring = count === 2 ? index * Math.PI + .1 : (index - 1) * Math.PI * 2 / (count - 1) + .13;
            const width = count === 2 ? 2.35 : count <= 4 ? 3.25 : 4.08;
            goal.set(Math.cos(ring) * width * spread, Math.sin(ring) * 2.08 - .16,
              Math.cos(angle) * .24);
            size = Math.min(1.08, 1.33 / count ** .26) * (1 + .075 * Math.cos(angle));
          }
        } else {
          const columns = 5;
          const rows = Math.ceil(count / columns);
          const inRow = Math.min(columns, count - Math.floor(index / columns) * columns);
          goal.set((index % columns - (inRow - 1) / 2) * 1.72 * packing,
            ((rows - 1) / 2 - Math.floor(index / columns)) * 4 / Math.max(1, rows - 1), 0);
          size = Math.min(.76, 2.2 / rows);
        }
      } else if (index === selected) {
        goal.set(0, .25, 1.2);
        size = 1.48;
      } else if (related.includes(index)) {
        const arc = related.indexOf(index) * 2 * Math.PI / related.length + (related.length <= 2 ? .17 : .43);
        goal.set(Math.cos(arc) * 3.6 * spread, Math.sin(arc) * 2.04 + .22, .1);
        size = .87;
      } else {
        const radius = (2.85 + (index % 4) * .18) * packing;
        goal.set(Math.cos(angle) * radius, Math.sin(angle) * radius * .72, -.9 - (index % 3) * .28);
        size = Math.min(.46, 1.35 / Math.sqrt(beans.length));
      }
      goal.multiplyScalar(density).add(center);
      intendedScales[index] = size * density;
      const neighboring = related.includes(index);
      labels[index].dataset.foreground = String(selected < 0 || neighboring);
      if (beans.length <= 9) {
        const scale = bounds.height / 10;
        const x = bounds.left + bounds.width / 2 + goal.x * scale - area.left;
        const y = bounds.top + bounds.height / 2 - (goal.y - intendedScales[index] * .96) * scale - area.top;
        labels[index].style.transform = `translate(${x}px, ${y}px) translateX(-50%)`;
      }
      const shade = index === selected ? shades.selected : selected < 0 ? shades.normal
        : neighboring ? shades.connected : shades.distant;
      const strength = index === selected ? .87 : selected < 0 || neighboring ? .7 : 0;
      particles.setAppearance(index, shade, strength);
    }
  }

  function layout() {
    if (contextLost || disposed) return;
    bounds = host.getBoundingClientRect();
    if (bounds.width === 0 || bounds.height === 0) return;
    const aspect = bounds.width / bounds.height;
    camera.left = -5 * aspect;
    camera.right = 5 * aspect;
    camera.updateProjectionMatrix();
    renderer.setSize(bounds.width, bounds.height, false);
    if (!opened || releasing) placeJar();
    dirty = true;
    if (!particles) return;

    area = target.getBoundingClientRect();
    const areaX = area.left + area.width * .5;
    const areaY = area.top + area.height * .48;
    center = worldPosition(areaX, areaY);
    openingRadius = Math.min(area.width * .38, area.height * .46);
    const openingSize = openingRadius * 10 / bounds.height;
    particles.setOpening(center, openingSize);
    if (releasing) {
      const jarBox = jar.getBoundingClientRect();
      particles.setRelease(
        worldPosition(jarBox.left + jarBox.width * .5, jarBox.top + jarBox.height * .735, .15),
        vessel.scale.x * .19,
      );
    }
    density = 10 * clamp(Math.min(area.width / 525, area.height / 380), .42, 1.38) * 53 / bounds.height;
    packing = area.width < 560 ? .84 : 1;
    shadow.position.copy(center).add(new Vector3(0, browsing ? -.99 * density : -openingSize * .91, -2));
    shadow.scale.set(browsing ? 3.85 * density : 1.75 * openingSize, 1.1 * density, 1);
    setGoals();

    positionStreams(areaX, areaY);
  }

  function placeJar() {
    if (!jarLoaded) return;
    const box = jar.getBoundingClientRect();
    const ratio = jar.naturalWidth / jar.naturalHeight;
    const height = Math.min(box.height, box.width / ratio);
    jarRest.copy(worldPosition(box.left + box.width / 2, box.top + box.height / 2, -.6));
    vessel.scale.set(height * ratio * 10 / bounds.height, height * 10 / bounds.height, 1);
  }

  function loadJar() {
    if (!jar.naturalWidth) return;
    jarLoaded = true;
    jarTexture.needsUpdate = true;
    vessel.visible = !opened;
    layout();
  }

  function clearKnowledge() {
    if (mesh) {
      for (const object of [mesh, particles.cloud]) {
        world.remove(object);
        object.geometry.dispose();
        object.material.dispose();
      }
      mesh.dispose();
      mesh = particles = undefined;
    }
    beans = [];
    indexFor.clear();
    positions = goals = scales = intendedScales = [];
    relations.forEach(line => { line.visible = false; });
    streams.forEach(stream => stream.set(null, 0));
    host.dataset.activeStreams = "0";
    shadow.visible = false;
  }

  function unlock(records) {
    opened = true;
    if (!records.length) {
      vessel.visible = false;
      host.dataset.pose = "empty";
      dirty = true;
      return false;
    }
    beans = records;
    mesh = new InstancedMesh(beanGeometry(), new MeshBasicMaterial(), beans.length);
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.material.visible = false;
    particles = beanCloud(beans.length, renderer.getPixelRatio());
    particles.cloud.renderOrder = 3;
    world.add(mesh, particles.cloud);
    beans.forEach((bean, index) => indexFor.set(bean.id, index));
    positions = beans.map(() => new Vector3());
    goals = beans.map(() => new Vector3());
    scales = beans.map(() => 0);
    intendedScales = beans.map(() => 0);
    elapsed = 0;
    unfolded = 0;
    initialized = false;
    releasing = !contextLost && !reducedMotion.matches && jarLoaded;
    vessel.visible = releasing;
    shadow.visible = true;
    focus();
    return releasing;
  }

  function lock() {
    clearKnowledge();
    leave();
    opened = releasing = pending = browsing = false;
    poised = 0;
    vessel.visible = jarLoaded;
    vessel.material.opacity = 1;
    jar.classList.remove("in-scene");
    host.dataset.pose = "locked";
    layout();
    if (!contextLost) renderer.clear();
  }

  function positionStreams(areaX, areaY) {
    const rail = activeBrews.getBoundingClientRect();
    const cups = [...activeBrews.querySelectorAll(".brew-cup")]
      .map(cup => cup.getBoundingClientRect())
      .filter(cup => cup.left >= area.right && cup.top + cup.height / 2 >= rail.top
        && cup.top + cup.height / 2 <= Math.min(rail.bottom, bounds.bottom))
      .slice(0, branches.length);
    host.dataset.activeStreams = String(cups.length);
    streams.forEach(stream => stream.set(null, 0));
    if (!cups.length) return;

    const depth = -1.7;
    const endpoints = cups.map(cup => worldPosition(cup.left + cup.width * .4, cup.top + cup.height * .42, depth));
    const start = worldPosition(
      areaX + openingRadius * (browsing ? .31 : .50),
      areaY + openingRadius * (browsing ? .35 : .40),
      depth,
    );
    const end = endpoints[Math.floor((endpoints.length - 1) / 2)];
    const junction = end.clone().add(new Vector3(-1.07, -.21, 0));
    const first = start.clone().lerp(junction, .35).add(new Vector3(0, -.62, 0));
    const second = junction.clone().add(new Vector3(-.62, 0, 0));
    flow.set(new CubicBezierCurve3(start, first, second, junction), .125 * density);
    endpoints.forEach((endpoint, index) => {
      const controlOut = junction.clone().add(new Vector3(.37, 0, 0));
      const controlIn = endpoint.clone().add(new Vector3(-.35, 0, 0));
      branches[index].set(new CubicBezierCurve3(junction, controlOut, controlIn, endpoint), .081 * density);
    });
  }

  function focus(id, ids = [], isBrowsing = false) {
    if (!particles) return;
    highlight(-1);
    selected = indexFor.get(id) ?? -1;
    browsing = isBrowsing;
    related = ids.map(link => indexFor.get(link)).filter(index => index !== undefined);
    host.dataset.pose = selected >= 0 ? "graph" : browsing ? "browse" : "pile";
    shadow.material.opacity = selected >= 0 ? .17 : browsing ? .035 : .18;
    target.style.cursor = "";
    if (bounds?.width) layout();
    dirty = true;
  }

  function animate(now) {
    if (contextLost || disposed) return;
    frame = requestAnimationFrame(animate);
    if (document.hidden) {
      lastTime = now;
      return;
    }
    const dt = Math.min((now - (lastTime ?? now)) / 1000, .045);
    lastTime = now;
    if (!bounds?.width || (reducedMotion.matches && !dirty)) return;
    if (!particles) {
      const pose = pending && !opened && !reducedMotion.matches ? 1 : 0;
      if (!dirty && Math.abs(pose - poised) < .001) return;
      poised += (pose - poised) * (reducedMotion.matches ? 1 : 1 - Math.exp(-13 * dt));
      vessel.position.copy(jarRest);
      vessel.position.y += .17 * poised;
      vessel.rotation.z = -.028 * poised;
      renderer.render(world, camera);
      if (!opened && jarLoaded) jar.classList.add("in-scene");
      dirty = false;
      return;
    }
    elapsed += dt;
    const mix = reducedMotion.matches || !initialized ? 1 : 1 - Math.exp(-9 * dt);
    unfolded += ((browsing ? 1 : 0) - unfolded) * (reducedMotion.matches ? 1 : 1 - Math.exp(-5.6 * dt));
    const assembled = reducedMotion.matches ? 1 : 1 - Math.exp(-5.8 * elapsed);
    const progress = !releasing || reducedMotion.matches ? 1 : Math.min(elapsed / .93, 1);
    if (releasing) {
      const dust = Math.max(0, 1 - progress * 1.44);
      vessel.position.copy(jarRest);
      vessel.position.y += .17 * poised - .24 * progress;
      vessel.rotation.z = -.028 * poised - .034 * progress;
      vessel.material.opacity = dust * dust;
      if (progress === 1) finishRelease();
    }
    particles.animate(reducedMotion.matches ? 0 : elapsed, unfolded, assembled, progress);
    for (let i = 0; i < beans.length; i++) {
      positions[i].lerp(goals[i], mix);
      const raised = i === hovered && !reducedMotion.matches ? 1.08 : 1;
      scales[i] += (intendedScales[i] * raised - scales[i]) * mix;
      node.position.copy(positions[i]);
      const angle = i * goldenAngle;
      const turn = reducedMotion.matches ? 0 : .11 * Math.sin(elapsed * .61 + angle);
      node.rotation.set(.36 * Math.cos(angle), -.16 + Math.sin(angle) * .33 + lean + turn,
        .78 + Math.sin(angle * .83) * .68);
      node.scale.setScalar(scales[i]);
      node.updateMatrix();
      mesh.setMatrixAt(i, node.matrix);
      particles.setMatrix(i, node.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
    particles.update();
    relations.forEach((line, index) => {
      const to = related[index];
      const from = positions[selected];
      const destination = positions[to];
      const distance = from && destination ? from.distanceTo(destination) : 0;
      line.visible = distance > .1;
      if (!line.visible) return;
      edgeStart.lerpVectors(from, destination, Math.min(.42, scales[selected] * .75 / distance));
      edgeEnd.lerpVectors(destination, from, Math.min(.42, scales[to] * .63 / distance));
      drawLine(line.geometry, [edgeStart, edgeEnd]);
    });
    for (const stream of streams) {
      stream.fade(clamp((progress - .55) * 2.3, 0, 1) * (browsing ? .55 : 1));
      stream.draw(reducedMotion.matches ? 0 : elapsed);
    }
    initialized = true;
    dirty = false;
    renderer.render(world, camera);
  }

  function pick(event) {
    if (!mesh || !bounds?.width || !initialized || contextLost) return undefined;
    mesh.computeBoundingSphere();
    const rect = host.getBoundingClientRect();
    pointer.set(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      1 - ((event.clientY - rect.top) / rect.height) * 2,
    );
    hit.setFromCamera(pointer, camera);
    return hit.intersectObject(mesh, false).find(({ instanceId }) => (
      selected < 0 || related.includes(instanceId)
    ))?.instanceId;
  }

  function overOpeningBean(event) {
    const rect = target.getBoundingClientRect();
    const x = (event.clientX - rect.left - rect.width * .5) / openingRadius;
    const y = (event.clientY - rect.top - rect.height * .48) / openingRadius;
    const across = x * .67 - y * .74;
    const along = x * .74 + y * .67;
    return (across / .75) ** 2 + along ** 2 < 1.17;
  }

  function move(event) {
    if (!browsing) {
      target.style.cursor = overOpeningBean(event) ? "pointer" : "";
      return;
    }
    const index = pick(event);
    const point = target.getBoundingClientRect();
    lean = reducedMotion.matches ? 0 : ((event.clientX - point.left) / point.width - .5) * .12;
    target.style.cursor = index === undefined ? "" : "pointer";
    highlight(index ?? -1);
  }

  function highlight(index) {
    if (hovered === index) return;
    labels[hovered]?.classList.remove("is-hovered");
    labels[index]?.classList.add("is-hovered");
    hovered = index;
  }

  function hoverLabel(event) {
    const button = event.target.closest("button[data-bean]");
    highlight(indexFor.get(button?.dataset.bean) ?? -1);
  }

  function leave() {
    lean = 0;
    highlight(-1);
    target.style.cursor = "";
  }

  function click(event) {
    if (!particles || releasing) return;
    if (!browsing) {
      if (overOpeningBean(event)) onExplore();
      return;
    }
    const index = pick(event);
    if (index !== undefined) onSelect(beans[index].id);
  }

  function lost(event) {
    event.preventDefault();
    contextLost = true;
    cancelAnimationFrame(frame);
    canvas.hidden = true;
    jar.classList.remove("in-scene");
    if (releasing) finishRelease();
    onAvailability(false);
  }

  function restored() {
    contextLost = false;
    canvas.hidden = false;
    onAvailability(Boolean(particles));
    layout();
    frame = requestAnimationFrame(animate);
  }

  function finishRelease() {
    releasing = false;
    vessel.visible = false;
    onEntered();
  }

  host.dataset.pose = "locked";
  jar.addEventListener("load", loadJar);
  if (jar.complete) loadJar();
  else layout();
  const resize = new ResizeObserver(layout);
  resize.observe(host);
  resize.observe(target);
  resize.observe(jar);
  resize.observe(activeBrews);
  activeBrews.addEventListener("scroll", layout, { passive: true });
  const motionPreferenceChanged = () => { dirty = true; };
  reducedMotion.addEventListener("change", motionPreferenceChanged);
  target.addEventListener("pointermove", move);
  target.addEventListener("pointerleave", leave);
  target.addEventListener("click", click);
  labelList.addEventListener("pointerover", hoverLabel);
  labelList.addEventListener("pointerleave", leave);
  canvas.addEventListener("webglcontextlost", lost);
  canvas.addEventListener("webglcontextrestored", restored);
  frame = requestAnimationFrame(animate);

  function dispose() {
    if (disposed) return;
    disposed = true;
    cancelAnimationFrame(frame);
    resize.disconnect();
    jar.removeEventListener("load", loadJar);
    activeBrews.removeEventListener("scroll", layout);
    reducedMotion.removeEventListener("change", motionPreferenceChanged);
    target.removeEventListener("pointermove", move);
    target.removeEventListener("pointerleave", leave);
    target.removeEventListener("click", click);
    labelList.removeEventListener("pointerover", hoverLabel);
    labelList.removeEventListener("pointerleave", leave);
    canvas.removeEventListener("webglcontextlost", lost);
    canvas.removeEventListener("webglcontextrestored", restored);
    clearKnowledge();
    jar.classList.remove("in-scene");
    target.style.cursor = "";
    vessel.geometry.dispose();
    vessel.material.dispose();
    jarTexture.dispose();
    shadow.geometry.dispose();
    shadow.material.map?.dispose();
    shadow.material.dispose();
    for (const line of relations) {
      world.remove(line);
      line.geometry.dispose();
      line.material.dispose();
    }
    for (const stream of streams) {
      world.remove(stream.object);
      stream.object.geometry.dispose();
      stream.object.material.dispose();
    }
    renderer.dispose();
    canvas.remove();
  }

  return {
    focus, layout, lock, unlock, dispose,
    get available() { return !contextLost && !disposed; },
    setPending(value) {
      if (disposed) return;
      pending = value;
      dirty = true;
    },
  };
}
