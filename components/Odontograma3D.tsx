import React, { useEffect, useImperativeHandle, useMemo, useRef, useState, forwardRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export type MarkColor3D = 'rojo' | 'azul';
export type Marks3DMap = Record<string, MarkColor3D>;

export interface Odontograma3DHandle {
  captureSnapshot: () => string | null;
}

interface Odontograma3DProps {
  modelUrl?: string;
  manifestUrl?: string;
  marks?: Marks3DMap;
  onMarksChange?: (next: Marks3DMap) => void;
  onCaptureSnapshot?: (dataUrl: string) => void;
}

interface ManifestElement {
  element: string;
}

interface ManifestStructure {
  id: string;
  fma?: string;
  sourceName?: string;
  elements: ManifestElement[];
}

interface DentalManifest {
  structures: ManifestStructure[];
}

interface ToothCatalogItem {
  node: THREE.Mesh;
  number: number | null;
  structureId: string | null;
  category: 'tooth' | 'gum' | 'bone' | 'other';
  archGroup: 'superior' | 'inferior' | 'other';
  originalPosition: THREE.Vector3;
  offset: THREE.Vector3;
  original: THREE.Material | THREE.Material[];
  selected: THREE.Material;
}

const quadrants = ['upper-right', 'upper-left', 'lower-left', 'lower-right'] as const;
const teeth = [
  'central-incisor',
  'lateral-incisor',
  'canine',
  'first-premolar',
  'second-premolar',
  'first-molar',
  'second-molar',
] as const;
const labels = [
  'Incisivo central',
  'Incisivo lateral',
  'Canino',
  'Primer premolar',
  'Segundo premolar',
  'Primer molar',
  'Segundo molar',
] as const;
const colors: Record<MarkColor3D, string> = { rojo: '#b91c1c', azul: '#1d4ed8' };

const fdi = (quadrant: number, index: number) => (quadrant + 1) * 10 + index + 1;
const ids = new Map<string, number>(
  quadrants.flatMap((quadrant, q) => teeth.map((tooth, i) => [`${quadrant}-${tooth}`, fdi(q, i)]))
);

function resolveStructure(
  mesh: THREE.Object3D,
  manifest: DentalManifest
): { structureId: string | null; number: number | null } {
  for (let node: THREE.Object3D | null = mesh; node; node = node.parent) {
    const userData = node.userData as Record<string, string | undefined>;
    const keys = [node.name, userData.id, userData.structureId, userData.structure_id, userData.fma];
    for (const key of keys) {
      if (!key) continue;
      if (ids.has(key)) {
        return { structureId: key, number: ids.get(key) ?? null };
      }
      const byId = manifest.structures.find((item) => item.id === key);
      if (byId) {
        return { structureId: byId.id, number: ids.get(byId.id) ?? null };
      }
      const entry = manifest.structures.find((item) =>
        [item.fma, item.sourceName, ...item.elements.map((element) => element.element)].includes(key)
      );
      if (entry) {
        return { structureId: entry.id, number: ids.get(entry.id) ?? null };
      }
    }
  }
  return { structureId: null, number: null };
}

function classifyStructure(
  structureId: string | null,
  number: number | null
): { category: ToothCatalogItem['category']; archGroup: ToothCatalogItem['archGroup'] } {
  if (number !== null) {
    return {
      category: 'tooth',
      archGroup: number < 30 ? 'superior' : 'inferior',
    };
  }
  if (structureId === 'upper-gum') return { category: 'gum', archGroup: 'superior' };
  if (structureId === 'lower-gum') return { category: 'gum', archGroup: 'inferior' };
  if (structureId === 'right-maxilla' || structureId === 'left-maxilla') {
    return { category: 'bone', archGroup: 'superior' };
  }
  if (structureId === 'mandible') return { category: 'bone', archGroup: 'inferior' };
  return { category: 'other', archGroup: 'other' };
}

const Odontograma3D = forwardRef<Odontograma3DHandle, Odontograma3DProps>(
  (
    {
      modelUrl = '/models/teeth.glb',
      manifestUrl = '/models/manifest.json',
      marks,
      onMarksChange,
      onCaptureSnapshot,
    },
    ref
  ) => {
    const container = useRef<HTMLDivElement | null>(null);
    const objects = useRef<ToothCatalogItem[]>([]);
    const resetCamera = useRef<(() => void) | null>(null);
    const renderSceneNow = useRef<(() => HTMLCanvasElement | null) | null>(null);

    const [selected, setSelected] = useState<number | null>(null);
    const [arch, setArch] = useState<'ambas' | 'superior' | 'inferior'>('ambas');
    const [separation, setSeparation] = useState<number>(0);
    const [surface, setSurface] = useState<string>('');
    const [status, setStatus] = useState<string>('Cargando modelo anatómico…');
    const [available, setAvailable] = useState<number[]>([]);
    const [draft, setDraft] = useState<Marks3DMap>({});

    const current = marks ?? draft;
    const change = onMarksChange ?? setDraft;

    const selectedRef = useRef<number | null>(selected);
    selectedRef.current = selected;
    const currentMarksRef = useRef<Marks3DMap>(current);
    currentMarksRef.current = current;
    const archRef = useRef(arch);
    archRef.current = arch;
    const separationRef = useRef(separation);
    separationRef.current = separation;

    function choose(number: number | null) {
      setSelected(number);
      setSurface('');
    }

    const groupedMarks = useMemo(() => {
      return (Object.entries(current) as Array<[string, MarkColor3D]>)
        .map(([k, color]) => {
          const [toothStr, surf] = k.split(':');
          return {
            key: k,
            tooth: Number(toothStr),
            surface: surf || '',
            color,
          };
        })
        .sort((a, b) => a.tooth - b.tooth || a.surface.localeCompare(b.surface));
    }, [current]);

    const captureSnapshot = (): string | null => {
      const glCanvas = renderSceneNow.current?.();
      if (!glCanvas || glCanvas.width === 0 || glCanvas.height === 0) return null;

      const out = document.createElement('canvas');
      out.width = 1280;
      out.height = 960;
      const ctx = out.getContext('2d');
      if (!ctx) return null;

      // Fondo clínico igual al componente (#f1f8fa)
      ctx.fillStyle = '#f1f8fa';
      ctx.fillRect(0, 0, out.width, out.height);

      // Encabezado
      ctx.fillStyle = '#132839';
      ctx.font = 'bold 34px Inter, system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText('ODONTOGRAMA 3D', 48, 62);

      const dateStr = new Date().toLocaleString('es-PE', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
      const archLabel =
        archRef.current === 'ambas'
          ? 'Arcadas: Ambas'
          : archRef.current === 'superior'
          ? 'Arcada: Superior'
          : 'Arcada: Inferior';

      const sepText = separationRef.current > 0 ? ` • SEPARACIÓN ${separationRef.current}%` : '';

      ctx.fillStyle = '#475569';
      ctx.font = 'bold 15px Inter, system-ui, sans-serif';
      ctx.fillText(`CLÍNICA DENTAL SAN MIGUEL • ${archLabel.toUpperCase()}${sepText} • ${dateStr}`, 48, 92);

      if (selectedRef.current) {
        const pieceName = labels[(selectedRef.current % 10) - 1] || '';
        ctx.fillStyle = '#0284c7';
        ctx.font = 'bold 16px Inter, system-ui, sans-serif';
        ctx.textAlign = 'right';
        ctx.fillText(`PIEZA SEÑALADA: ${selectedRef.current} (${pieceName.toUpperCase()})`, out.width - 48, 66);
      }

      // Marco del modelo 3D
      const viewportX = 48;
      const viewportY = 120;
      const viewportW = out.width - 96;
      const viewportH = 600;

      ctx.fillStyle = '#e6f2f6';
      ctx.beginPath();
      ctx.roundRect(viewportX, viewportY, viewportW, viewportH, 24);
      ctx.fill();
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 2;
      ctx.stroke();

      const scale = Math.min((viewportW - 32) / glCanvas.width, (viewportH - 32) / glCanvas.height);
      const drawW = glCanvas.width * scale;
      const drawH = glCanvas.height * scale;
      const drawX = viewportX + (viewportW - drawW) / 2;
      const drawY = viewportY + (viewportH - drawH) / 2;
      ctx.drawImage(glCanvas, drawX, drawY, drawW, drawH);

      // Panel inferior de hallazgos
      const panelY = 744;
      const panelH = 172;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.roundRect(48, panelY, out.width - 96, panelH, 20);
      ctx.fill();
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.fillStyle = '#132839';
      ctx.font = 'bold 15px Inter, system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText('MARCAS POR CARA / PIEZA SEÑALADA:', 74, panelY + 34);

      const entries = Object.entries(currentMarksRef.current) as Array<[string, MarkColor3D]>;
      if (entries.length === 0) {
        ctx.fillStyle = '#475569';
        ctx.font = '600 16px Inter, system-ui, sans-serif';
        const fallbackMsg = selectedRef.current
          ? `Pieza ${selectedRef.current} señalada en el modelo 3D (sin caras coloreadas).`
          : 'Captura anatómica 3D sin caras coloreadas.';
        ctx.fillText(fallbackMsg, 74, panelY + 76);
      } else {
        const cols = 3;
        const maxShow = 9;
        entries.slice(0, maxShow).forEach(([k, color], idx) => {
          const col = idx % cols;
          const row = Math.floor(idx / cols);
          const itemX = 74 + col * 385;
          const itemY = panelY + 68 + row * 34;

          ctx.fillStyle = colors[color] || '#b91c1c';
          ctx.beginPath();
          ctx.arc(itemX + 7, itemY - 5, 7, 0, Math.PI * 2);
          ctx.fill();

          const [t, s] = k.split(':');
          ctx.fillStyle = '#132839';
          ctx.font = 'bold 15px Inter, system-ui, sans-serif';
          ctx.fillText(`Pieza ${t} · ${s} (${String(color).toUpperCase()})`, itemX + 24, itemY);
        });
        if (entries.length > maxShow) {
          ctx.fillStyle = '#64748b';
          ctx.font = 'bold 13px Inter, system-ui, sans-serif';
          ctx.fillText(`+${entries.length - maxShow} marcas adicionales`, 74, panelY + 154);
        }
      }

      return out.toDataURL('image/png');
    };

    useImperativeHandle(ref, () => ({
      captureSnapshot,
    }));

    useEffect(() => {
      const host = container.current;
      if (!host) return;

      let renderer: THREE.WebGLRenderer;
      try {
        renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
      } catch {
        setStatus('El navegador no pudo iniciar WebGL.');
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

      resetCamera.current = () => {
        controls.reset();
        renderer.render(scene, camera);
      };

      renderSceneNow.current = () => {
        anatomy?.updateMatrixWorld(true);
        controls.update();
        renderer.render(scene, camera);
        return renderer.domElement;
      };

      const abort = new AbortController();
      const fetchAsset = async <T,>(url: string, mode: 'binary' | 'json'): Promise<T> => {
        const response = await fetch(url, { signal: abort.signal });
        if (!response.ok) throw new Error('Archivo inaccesible');
        return (mode === 'json' ? response.json() : response.arrayBuffer()) as Promise<T>;
      };

      let anatomy: THREE.Group | null = null;
      function dispose(root: THREE.Object3D) {
        const materials = new Set<THREE.Material>();
        root.traverse((node) => {
          if (!(node instanceof THREE.Mesh)) return;
          node.geometry.dispose();
          for (const material of [node.material].flat()) {
            if (material) materials.add(material);
          }
        });
        materials.forEach((material) => material.dispose());
      }

      setStatus('Cargando modelo anatómico…');
      setAvailable([]);

      Promise.all([
        fetchAsset<ArrayBuffer>(modelUrl, 'binary'),
        fetchAsset<DentalManifest>(manifestUrl, 'json'),
      ])
        .then(([buffer, manifest]) =>
          new GLTFLoader().parseAsync(buffer, '').then((gltf) => ({ gltf, manifest }))
        )
        .then(({ gltf, manifest }) => {
          anatomy = gltf.scene;
          if (abort.signal.aborted) {
            dispose(anatomy);
            return;
          }

          anatomy.updateMatrixWorld(true);
          const box = new THREE.Box3().setFromObject(anatomy);
          const span = box.getSize(new THREE.Vector3()).length();
          if (span <= 0) throw new Error('Geometría vacía');

          interface MeshMeta {
            node: THREE.Mesh;
            number: number | null;
            structureId: string | null;
            category: ToothCatalogItem['category'];
            archGroup: ToothCatalogItem['archGroup'];
            originalPosition: THREE.Vector3;
            center: THREE.Vector3;
            original: THREE.Material | THREE.Material[];
            selected: THREE.Material;
          }

          const rawMeshes: MeshMeta[] = [];
          const meshBox = new THREE.Box3();
          anatomy.traverse((node) => {
            if (!(node instanceof THREE.Mesh)) return;
            const { structureId, number } = resolveStructure(node, manifest);
            const { category, archGroup } = classifyStructure(structureId, number);
            const material = Array.isArray(node.material) ? node.material[0] : node.material;
            const highlight = material.clone();
            if ('color' in highlight && highlight.color instanceof THREE.Color) {
              highlight.color.set('#62d2ec');
            }
            meshBox.setFromObject(node);
            const center = meshBox.getCenter(new THREE.Vector3());
            rawMeshes.push({
              node,
              number,
              structureId,
              category,
              archGroup,
              originalPosition: node.position.clone(),
              center,
              original: node.material,
              selected: highlight,
            });
          });

          const upperTeeth = rawMeshes.filter((m) => m.category === 'tooth' && m.archGroup === 'superior');
          const lowerTeeth = rawMeshes.filter((m) => m.category === 'tooth' && m.archGroup === 'inferior');
          const allTeeth = [...upperTeeth, ...lowerTeeth];
          const fallbackCenter = box.getCenter(new THREE.Vector3());

          const avg = (items: MeshMeta[], pick: (m: MeshMeta) => number, fallback: number) =>
            items.length ? items.reduce((sum, item) => sum + pick(item), 0) / items.length : fallback;

          const upperMeanY = avg(upperTeeth, (m) => m.center.y, fallbackCenter.y + 0.1);
          const lowerMeanY = avg(lowerTeeth, (m) => m.center.y, fallbackCenter.y - 0.1);
          const archMidY = (upperMeanY + lowerMeanY) / 2;
          const archSignY = upperMeanY >= lowerMeanY ? 1 : -1;
          const archCenterX = avg(allTeeth, (m) => m.center.x, fallbackCenter.x);
          const archCenterZ = avg(allTeeth, (m) => m.center.z, fallbackCenter.z);

          const parentLinearInv = new THREE.Matrix3();
          const catalog: ToothCatalogItem[] = rawMeshes.map((meta) => {
            const isUpper =
              meta.archGroup === 'superior' ||
              (meta.archGroup === 'other' &&
                (archSignY > 0 ? meta.center.y >= archMidY : meta.center.y <= archMidY));
            const jawDirY = isUpper ? archSignY : -archSignY;

            const radialXZ = new THREE.Vector3(
              meta.center.x - archCenterX,
              0,
              meta.center.z - archCenterZ
            );
            if (radialXZ.lengthSq() > 1e-6) {
              radialXZ.normalize();
            } else {
              radialXZ.set(0, 0, 0);
            }

            const worldOffset = new THREE.Vector3();
            if (meta.category === 'tooth') {
              worldOffset.y = jawDirY * 0.05 * span;
              worldOffset.addScaledVector(radialXZ, 0.105 * span);
            } else if (meta.category === 'gum') {
              worldOffset.y = jawDirY * 0.12 * span;
            } else if (meta.category === 'bone') {
              worldOffset.y = jawDirY * 0.18 * span;
              if (meta.structureId === 'right-maxilla' || meta.structureId === 'left-maxilla') {
                const sideSign =
                  Math.sign(meta.center.x - archCenterX) ||
                  (meta.structureId === 'left-maxilla' ? 1 : -1);
                worldOffset.x = sideSign * 0.075 * span;
              }
            } else {
              worldOffset.y = jawDirY * 0.12 * span;
            }

            // Convertir el desplazamiento desde el espacio de `anatomy` al espacio local de `node.parent`
            const localOffset = worldOffset.clone();
            if (meta.node.parent && meta.node.parent !== anatomy) {
              parentLinearInv.setFromMatrix4(meta.node.parent.matrixWorld).invert();
              localOffset.applyMatrix3(parentLinearInv);
            }

            return {
              node: meta.node,
              number: meta.number,
              structureId: meta.structureId,
              category: meta.category,
              archGroup: meta.archGroup,
              originalPosition: meta.originalPosition,
              offset: localOffset,
              original: meta.original,
              selected: meta.selected,
            };
          });

          const holder = new THREE.Group();
          const scale = 3 / span;
          holder.scale.setScalar(scale);
          holder.position.copy(fallbackCenter).multiplyScalar(-scale);
          holder.add(anatomy);
          scene.add(holder);

          objects.current = catalog;
          const match = [...new Set(catalog.map((item) => item.number).filter((n): n is number => Boolean(n)))];
          setAvailable(match);
          setStatus(match.length === 28 ? '' : 'La correspondencia FDI del modelo está incompleta.');
          controls.saveState();
        })
        .catch(() => {
          if (!abort.signal.aborted) setStatus('No se pudo cargar el GLB o su manifest.json. Revisa las rutas.');
        });

      const canvas = renderer.domElement;
      const ray = new THREE.Raycaster();
      const pointer = new THREE.Vector2();
      let start: [number, number] | null = null;

      function down(event: PointerEvent) {
        start = [event.clientX, event.clientY];
      }

      function up(event: PointerEvent) {
        if (!start || Math.hypot(event.clientX - start[0], event.clientY - start[1]) > 6) return;
        const rect = canvas.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        anatomy?.updateMatrixWorld(true);
        pointer.set(
          (2 * (event.clientX - rect.left)) / rect.width - 1,
          1 - (2 * (event.clientY - rect.top)) / rect.height
        );
        ray.setFromCamera(pointer, camera);
        const visible = objects.current.filter((item) => item.node.visible);
        const hit = ray.intersectObjects(
          visible.map((item) => item.node),
          false
        )[0];
        if (hit) {
          const tooth = visible.find((item) => item.node === hit.object)?.number ?? null;
          if (tooth) choose(tooth);
        }
      }

      canvas.addEventListener('pointerdown', down);
      canvas.addEventListener('pointerup', up);

      return () => {
        abort.abort();
        renderer.setAnimationLoop(null);
        resize.disconnect();
        canvas.removeEventListener('pointerdown', down);
        canvas.removeEventListener('pointerup', up);
        for (const item of objects.current) {
          item.node.position.copy(item.originalPosition);
          item.node.material = item.original;
          item.selected.dispose();
        }
        objects.current = [];
        if (anatomy) dispose(anatomy);
        controls.dispose();
        renderer.dispose();
        canvas.remove();
        resetCamera.current = null;
        renderSceneNow.current = null;
      };
    }, [modelUrl, manifestUrl]);

    useEffect(() => {
      const factor = separation / 100;
      for (const item of objects.current) {
        item.node.position.copy(item.originalPosition).addScaledVector(item.offset, factor);
        item.node.updateMatrixWorld();
        item.node.material = item.number && item.number === selected ? item.selected : item.original;
        item.node.visible = arch === 'ambas' || item.archGroup === arch;
      }
    }, [selected, arch, available, separation]);

    const position = selected ? selected % 10 : 0;
    const surfaces = selected
      ? [
          'Mesial',
          'Distal',
          'Vestibular',
          selected < 30 ? 'Palatina' : 'Lingual',
          position < 4 ? 'Incisal' : 'Oclusal',
        ]
      : [];
    const key = surface ? `${selected}:${surface}` : '';

    function mark(color: MarkColor3D | null) {
      if (!key) return;
      const next = { ...current };
      if (color) next[key] = color;
      else delete next[key];
      change(next);
    }

    function removeMark(k: string) {
      const next = { ...current };
      delete next[k];
      change(next);
    }

    return (
      <section className="w-full rounded-[24px] p-5 bg-[#f1f8fa] text-[#132839] border border-[#cbd5e1] shadow-lg space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-xl font-black tracking-tight text-[#132839]">Odontograma 3D</h2>
          <div className="flex flex-wrap items-center gap-2">
            <label className="text-xs font-bold text-[#132839] flex items-center gap-1.5">
              Arcada
              <select
                value={arch}
                onChange={(event) => {
                  setArch(event.target.value as 'ambas' | 'superior' | 'inferior');
                  choose(null);
                }}
                className="h-9 px-2.5 rounded-lg bg-white border border-slate-300 text-xs font-bold text-[#132839]"
              >
                <option value="ambas">Ambas</option>
                <option value="superior">Superior</option>
                <option value="inferior">Inferior</option>
              </select>
            </label>
            <button
              type="button"
              onClick={() => {
                setSeparation(0);
                resetCamera.current?.();
              }}
              className="h-9 px-3 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-xs font-bold text-[#132839] transition-colors"
            >
              Restablecer vista
            </button>
            {onCaptureSnapshot && (
              <button
                type="button"
                onClick={() => {
                  const dataUrl = captureSnapshot();
                  if (dataUrl) onCaptureSnapshot(dataUrl);
                }}
                className="h-9 px-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm transition-colors"
              >
                <span className="material-symbols-outlined text-base">photo_camera</span>
                Capturar foto
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 rounded-xl bg-white/80 border border-slate-300 px-3.5 py-2.5">
          <label
            htmlFor="separar-anatomia-range"
            className="text-xs font-bold text-[#132839] whitespace-nowrap"
          >
            Separar anatomía
          </label>
          <input
            id="separar-anatomia-range"
            type="range"
            min={0}
            max={100}
            step={1}
            value={separation}
            onChange={(event) => setSeparation(Number(event.target.value))}
            aria-label="Separar anatomía"
            className="flex-1 min-w-[160px] accent-sky-600 cursor-pointer"
          />
          <span className="w-11 text-right text-xs font-black text-sky-700 tabular-nums">
            {separation}%
          </span>
        </div>

        {status && (
          <p role="status" className="text-xs font-bold text-sky-700">
            {status}
          </p>
        )}

        <div
          ref={container}
          aria-label="Modelo dental 3D"
          className="w-full rounded-2xl bg-[#e6f2f6]/60 border border-slate-200 touch-none cursor-grab active:cursor-grabbing"
          style={{ height: 'min(48vh, 440px)', minHeight: 260 }}
        />

        <div className="flex flex-wrap items-center gap-3">
          <label className="text-xs font-bold text-[#132839] flex items-center gap-2">
            Pieza FDI
            <select
              value={selected ?? ''}
              onChange={(event) => choose(Number(event.target.value) || null)}
              className="h-9 px-3 rounded-lg bg-white border border-slate-300 text-xs font-bold text-[#132839]"
            >
              <option value="">Selecciona una pieza</option>
              {available
                .filter((number) => arch === 'ambas' || (arch === 'superior' ? number < 30 : number > 30))
                .sort((a, b) => a - b)
                .map((number) => (
                  <option key={number} value={number}>
                    {number} · {labels[(number % 10) - 1]}
                  </option>
                ))}
            </select>
          </label>
          {selected && (
            <span className="text-xs font-black text-sky-700">
              Pieza {selected} · {labels[(selected % 10) - 1]}
            </span>
          )}
        </div>

        {selected && (
          <fieldset className="rounded-xl border border-slate-300 bg-white/80 p-3.5 space-y-2.5">
            <legend className="px-2 text-xs font-black text-[#132839]">
              Caras de la pieza {selected}
            </legend>
            <div className="flex flex-wrap gap-1.5">
              {surfaces.map((name) => {
                const color = colors[current[`${selected}:${name}`]];
                const isPressed = surface === name;
                return (
                  <button
                    type="button"
                    key={name}
                    aria-pressed={isPressed}
                    onClick={() => setSurface(name)}
                    style={{
                      backgroundColor: color || '#ffffff',
                      color: color ? '#ffffff' : '#132839',
                    }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-all ${
                      isPressed
                        ? 'border-[#132839] ring-2 ring-sky-400'
                        : 'border-slate-300 hover:border-slate-400'
                    }`}
                  >
                    {name}
                  </button>
                );
              })}
            </div>
            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                disabled={!key}
                onClick={() => mark('rojo')}
                className="px-3 py-1.5 rounded-lg bg-[#b91c1c] disabled:opacity-40 text-white text-xs font-bold"
              >
                Marcar en rojo
              </button>
              <button
                type="button"
                disabled={!key}
                onClick={() => mark('azul')}
                className="px-3 py-1.5 rounded-lg bg-[#1d4ed8] disabled:opacity-40 text-white text-xs font-bold"
              >
                Marcar en azul
              </button>
              <button
                type="button"
                disabled={!key || !current[key]}
                onClick={() => mark(null)}
                className="px-3 py-1.5 rounded-lg bg-slate-200 hover:bg-slate-300 disabled:opacity-40 text-[#132839] text-xs font-bold"
              >
                Borrar marca
              </button>
            </div>
          </fieldset>
        )}

        {/* Panel de marcas por cara */}
        <div className="rounded-xl border border-slate-300 bg-white/80 p-3.5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-black text-[#132839]">
              Marcas por cara ({groupedMarks.length})
            </span>
            {groupedMarks.length > 0 && (
              <button
                type="button"
                onClick={() => change({})}
                className="text-[11px] font-bold text-rose-700 hover:underline"
              >
                Limpiar todo
              </button>
            )}
          </div>
          {groupedMarks.length === 0 ? (
            <p className="text-xs text-slate-500">Sin marcas registradas aún.</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {groupedMarks.map((item) => (
                <div
                  key={item.key}
                  onClick={() => {
                    setSelected(item.tooth);
                    setSurface(item.surface);
                  }}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold text-white cursor-pointer"
                  style={{ backgroundColor: colors[item.color] }}
                >
                  <span>
                    {item.tooth}:{item.surface}
                  </span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      removeMark(item.key);
                    }}
                    className="ml-1 opacity-80 hover:opacity-100"
                    title="Borrar marca"
                  >
                    ✕
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <p className="text-xs text-slate-600">
          <small>
            Modelo anatómico de referencia de BodyParts3D / Anatomography, adaptado por OrganUI.{' '}
            <a
              href="https://github.com/organui/teeth-3d/blob/main/public/models/ATTRIBUTION.md"
              target="_blank"
              rel="noreferrer"
              className="underline"
            >
              Créditos
            </a>
            {' · '}
            <a
              href="https://creativecommons.org/licenses/by-sa/2.1/jp/deed.en"
              target="_blank"
              rel="noreferrer"
              className="underline"
            >
              CC BY-SA 2.1 Japón
            </a>
          </small>
        </p>
      </section>
    );
  }
);

Odontograma3D.displayName = 'Odontograma3D';

export default Odontograma3D;
