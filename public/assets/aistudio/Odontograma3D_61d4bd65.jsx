import React, { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

const quadrants = ["upper-right", "upper-left", "lower-left", "lower-right"];
const teeth = ["central-incisor", "lateral-incisor", "canine", "first-premolar",
  "second-premolar", "first-molar", "second-molar"];
const labels = ["Incisivo central", "Incisivo lateral", "Canino", "Primer premolar",
  "Segundo premolar", "Primer molar", "Segundo molar"];
const colors = { rojo: "#b91c1c", azul: "#1d4ed8" };
const fdi = (quadrant, index) => (quadrant + 1) * 10 + index + 1;
const ids = new Map(quadrants.flatMap((quadrant, q) =>
  teeth.map((tooth, i) => [quadrant + "-" + tooth, fdi(q, i)])));

function meshNumber(mesh, manifest) {
  for (let node = mesh; node; node = node.parent) {
    const keys = [node.name, node.userData.id, node.userData.structureId, node.userData.structure_id, node.userData.fma];
    for (const key of keys) {
      if (ids.has(key)) return ids.get(key);
      const entry = manifest.structures.find(item =>
        key && [item.fma, item.sourceName, ...item.elements.map(element => element.element)].includes(key));
      if (entry && ids.has(entry.id)) return ids.get(entry.id);
    }
  }
  return null;
}

export default function Odontograma3D({
  modelUrl = "/models/teeth.glb", manifestUrl = "/models/manifest.json",
  marks, onMarksChange
}) {
  const container = useRef(null);
  const objects = useRef([]);
  const resetCamera = useRef(null);
  const [selected, setSelected] = useState(null);
  const [arch, setArch] = useState("ambas");
  const [surface, setSurface] = useState("");
  const [status, setStatus] = useState("Cargando modelo anatómico…");
  const [available, setAvailable] = useState([]);
  const [draft, setDraft] = useState({});
  const current = marks ?? draft;
  const change = onMarksChange ?? setDraft;

  function choose(number) {
    setSelected(number);
    setSurface("");
  }

  useEffect(() => {
    const host = container.current;
    let renderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    } catch {
      setStatus("El navegador no pudo iniciar WebGL.");
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    host.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(40, 1, 0.01, 100);
    camera.position.set(0, 0, 4);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    scene.add(new THREE.HemisphereLight(0xffffff, 0x7e94a9, 2.1));
    const light = new THREE.DirectionalLight(0xffffff, 2);
    light.position.set(2, 4, 5);
    scene.add(light);
    const resize = new ResizeObserver(() => {
      const bounds = host.getBoundingClientRect();
      if (!bounds.width || !bounds.height) return;
      renderer.setSize(bounds.width, bounds.height);
      camera.aspect = bounds.width / bounds.height;
      camera.updateProjectionMatrix();
    });
    resize.observe(host);
    renderer.setAnimationLoop(() => {
      controls.update();
      renderer.render(scene, camera);
    });
    resetCamera.current = () => controls.reset();
    const abort = new AbortController();
    const fetchAsset = async (url, mode) => {
      const response = await fetch(url, { signal: abort.signal });
      if (!response.ok) throw new Error("Archivo inaccesible");
      return mode === "json" ? response.json() : response.arrayBuffer();
    };
    let anatomy;
    function dispose(root) {
      const materials = new Set();
      root.traverse(node => {
        if (!node.isMesh) return;
        node.geometry.dispose();
        for (const material of [node.material].flat()) materials.add(material);
      });
      materials.forEach(material => material.dispose());
    }
    setStatus("Cargando modelo anatómico…");
    setAvailable([]);
    Promise.all([fetchAsset(modelUrl, "binary"), fetchAsset(manifestUrl, "json")])
      .then(([buffer, manifest]) => new GLTFLoader().parseAsync(buffer, "")
        .then(gltf => ({ gltf, manifest })))
      .then(({ gltf, manifest }) => {
        anatomy = gltf.scene;
        if (abort.signal.aborted) {
          dispose(anatomy);
          return;
        }
        const box = new THREE.Box3().setFromObject(anatomy);
        const span = box.getSize(new THREE.Vector3()).length();
        if (span <= 0) throw new Error("Geometría vacía");
        const holder = new THREE.Group();
        const scale = 3 / span;
        holder.scale.setScalar(scale);
        holder.position.copy(box.getCenter(new THREE.Vector3())).multiplyScalar(-scale);
        holder.add(anatomy);
        scene.add(holder);
        const catalog = [];
        anatomy.traverse(node => {
          if (!node.isMesh) return;
          const number = meshNumber(node, manifest);
          const material = Array.isArray(node.material) ? node.material[0] : node.material;
          catalog.push({ node, number, original: node.material, selected: material.clone() });
          const highlight = catalog[catalog.length - 1].selected;
          highlight.color?.set("#62d2ec");
        });
        objects.current = catalog;
        const match = [...new Set(catalog.map(item => item.number).filter(Boolean))];
        setAvailable(match);
        setStatus(match.length === 28 ? "" : "La correspondencia FDI del modelo está incompleta.");
        controls.saveState();
      })
      .catch(() => {
        if (!abort.signal.aborted) setStatus("No se pudo cargar el GLB o su manifest.json. Revisa las rutas.");
      });

    const canvas = renderer.domElement;
    const ray = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let start = null;
    function down(event) { start = [event.clientX, event.clientY]; }
    function up(event) {
      if (!start || Math.hypot(event.clientX - start[0], event.clientY - start[1]) > 6) return;
      const rect = canvas.getBoundingClientRect();
      pointer.set(2 * (event.clientX - rect.left) / rect.width - 1,
        1 - 2 * (event.clientY - rect.top) / rect.height);
      ray.setFromCamera(pointer, camera);
      const visible = objects.current.filter(item => item.node.visible);
      const hit = ray.intersectObjects(visible.map(item => item.node), false)[0];
      if (hit) { const tooth = visible.find(item => item.node === hit.object).number; if (tooth) choose(tooth); }
    }
    canvas.addEventListener("pointerdown", down);
    canvas.addEventListener("pointerup", up);
    return () => {
      abort.abort();
      renderer.setAnimationLoop(null);
      resize.disconnect();
      canvas.removeEventListener("pointerdown", down);
      canvas.removeEventListener("pointerup", up);
      for (const item of objects.current) {
        item.node.material = item.original;
        item.selected.dispose();
      }
      objects.current = [];
      if (anatomy) dispose(anatomy);
      controls.dispose();
      renderer.dispose();
      canvas.remove();
      resetCamera.current = null;
    };
  }, [modelUrl, manifestUrl]);

  useEffect(() => {
    for (const item of objects.current) {
      item.node.material = item.number && item.number === selected ? item.selected : item.original;
      item.node.visible = arch === "ambas" || Boolean(item.number &&
        (arch === "superior" ? item.number < 30 : item.number > 30));
    }
  }, [selected, arch, available]);

  const position = selected % 10;
  const surfaces = selected ? ["Mesial", "Distal", "Vestibular",
    selected < 30 ? "Palatina" : "Lingual", position < 4 ? "Incisal" : "Oclusal"] : [];
  const key = surface ? selected + ":" + surface : "";
  function mark(color) {
    if (!key) return;
    const next = { ...current };
    if (color) next[key] = color;
    else delete next[key];
    change(next);
  }

  return (
    <section style={{ color: "#132839", background: "#f1f8fa", padding: 16, borderRadius: 16 }}>
      <h2>Odontograma 3D</h2>
      <label>Arcada{" "}
        <select value={arch} onChange={event => { setArch(event.target.value); choose(null); }}>
          <option value="ambas">Ambas</option>
          <option value="superior">Superior</option>
          <option value="inferior">Inferior</option>
        </select>
      </label>{" "}
      <button type="button" onClick={() => resetCamera.current?.()}>Restablecer vista</button>
      {status && <p role="status">{status}</p>}
      <div ref={container} aria-label="Modelo dental 3D"
        style={{ height: "min(48vh, 440px)", minHeight: 260, touchAction: "none" }} />
      <label>Pieza FDI{" "}
        <select value={selected ?? ""} onChange={event => choose(Number(event.target.value) || null)}>
          <option value="">Selecciona una pieza</option>
          {available.filter(number => arch === "ambas" ||
            (arch === "superior" ? number < 30 : number > 30)).sort((a, b) => a - b)
            .map(number => <option key={number} value={number}>{number} · {labels[number % 10 - 1]}</option>)}
        </select>
      </label>
      {selected && <fieldset>
        <legend>Caras de la pieza {selected}</legend>
        {surfaces.map(name => {
          const color = colors[current[selected + ":" + name]];
          return <button type="button" key={name} aria-pressed={surface === name}
            onClick={() => setSurface(name)}
            style={{ margin: 3, backgroundColor: color, color: color ? "white" : undefined }}>
            {name}
          </button>;
        })}
        <div>
          <button type="button" disabled={!key} onClick={() => mark("rojo")}>Marcar en rojo</button>{" "}
          <button type="button" disabled={!key} onClick={() => mark("azul")}>Marcar en azul</button>{" "}
          <button type="button" disabled={!key || !current[key]} onClick={() => mark(null)}>Borrar marca</button>
        </div>
      </fieldset>}
      <p><small>Modelo anatómico de referencia de BodyParts3D / Anatomography, adaptado por OrganUI.
        {" "}<a href="https://github.com/organui/teeth-3d/blob/main/public/models/ATTRIBUTION.md">Créditos</a>
        {" · "}<a href="https://creativecommons.org/licenses/by-sa/2.1/jp/deed.en">CC BY-SA 2.1 Japón</a></small></p>
    </section>
  );
}

