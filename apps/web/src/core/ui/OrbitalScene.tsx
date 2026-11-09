import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import * as THREE from "three";
import "./OrbitalScene.css";

export type OrbitalSceneHandle = {
  pulse: (strength?: number) => void;
};

type Props = {
  className?: string;
  ariaLabel?: string;
};

type Pulse = {
  ring: THREE.LineLoop;
  material: THREE.LineBasicMaterial;
  geometry: THREE.BufferGeometry;
  bornAt: number;
  duration: number;
  startScale: number;
  endScale: number;
  startOpacity: number;
};

export const OrbitalScene = forwardRef<OrbitalSceneHandle, Props>(function OrbitalScene(
  { className, ariaLabel = "Aktivite görseli" },
  ref,
) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pulseQueueRef = useRef<Pulse[]>([]);
  const renderingRef = useRef(false);
  const [fallback, setFallback] = useState(false);

  useImperativeHandle(ref, () => ({
    pulse: (strength = 1) => {
      if (!renderingRef.current) return;
      pulseQueueRef.current.push({
        ring: null!,
        material: null!,
        geometry: null!,
        bornAt: performance.now(),
        duration: 1400 + strength * 200,
        startScale: 0.8,
        endScale: 2.4 + strength * 0.6,
        startOpacity: 0.7 + Math.min(strength * 0.1, 0.25),
      });
    },
  }), []);

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: "high-performance" });
    } catch {
      setFallback(true);
      return;
    }
    renderingRef.current = true;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(46, 1, 0.1, 100);
    camera.position.set(0, 0.6, 8);

    const group = new THREE.Group();
    scene.add(group);

    const core = new THREE.Mesh(
      new THREE.IcosahedronGeometry(1.05, 2),
      new THREE.MeshBasicMaterial({
        color: 0x6366f1,
        wireframe: true,
        transparent: true,
        opacity: 0.72,
      }),
    );
    group.add(core);

    const ringMaterial = new THREE.LineBasicMaterial({
      color: 0x8b5cf6,
      transparent: true,
      opacity: 0.28,
    });

    const ringGeometries: THREE.BufferGeometry[] = [];
    [1.75, 2.55, 3.35].forEach((radius, index) => {
      const curve = new THREE.EllipseCurve(0, 0, radius, radius * (0.54 + index * 0.03), 0, Math.PI * 2);
      const points = curve.getPoints(128).map((p) => new THREE.Vector3(p.x, p.y, 0));
      const geometry = new THREE.BufferGeometry().setFromPoints(points);
      ringGeometries.push(geometry);
      const ring = new THREE.LineLoop(geometry, ringMaterial);
      ring.rotation.x = 0.78 + index * 0.15;
      ring.rotation.z = index * 0.6;
      group.add(ring);
    });

    const particleCount = 420;
    const positions = new Float32Array(particleCount * 3);
    for (let i = 0; i < particleCount; i += 1) {
      const radius = 1.6 + Math.random() * 4.2;
      const angle = Math.random() * Math.PI * 2;
      positions[i * 3] = Math.cos(angle) * radius;
      positions[i * 3 + 1] = (Math.random() - 0.5) * 4.8;
      positions[i * 3 + 2] = Math.sin(angle) * radius * 0.62;
    }
    const particleGeometry = new THREE.BufferGeometry();
    particleGeometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    const particleMaterial = new THREE.PointsMaterial({
      color: 0xa5b4fc,
      size: 0.035,
      transparent: true,
      opacity: 0.62,
    });
    const particles = new THREE.Points(particleGeometry, particleMaterial);
    group.add(particles);

    const nodeMaterial = new THREE.MeshBasicMaterial({
      color: 0xa78bfa,
      transparent: true,
      opacity: 0.82,
    });
    const nodeGeometry = new THREE.BoxGeometry(0.17, 0.17, 0.17);
    const nodes: THREE.Mesh[] = [];
    for (let i = 0; i < 16; i += 1) {
      const angle = (i / 16) * Math.PI * 2;
      const node = new THREE.Mesh(nodeGeometry, nodeMaterial);
      node.position.set(Math.cos(angle) * 2.8, Math.sin(angle * 1.5) * 1.15, Math.sin(angle) * 1.45);
      nodes.push(node);
      group.add(node);
    }

    let pointerX = 0;
    let pointerY = 0;
    const handlePointer = (event: PointerEvent) => {
      const rect = container.getBoundingClientRect();
      pointerX = ((event.clientX - rect.left) / rect.width - 0.5) * 0.4;
      pointerY = ((event.clientY - rect.top) / rect.height - 0.5) * 0.4;
    };
    container.addEventListener("pointermove", handlePointer);

    const resize = () => {
      const rect = container.getBoundingClientRect();
      camera.aspect = rect.width / Math.max(rect.height, 1);
      camera.updateProjectionMatrix();
      renderer.setSize(rect.width, rect.height, false);
    };

    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(container);
    resize();

    const liveRings: Array<{
      ring: THREE.LineLoop;
      material: THREE.LineBasicMaterial;
      geometry: THREE.BufferGeometry;
      bornAt: number;
      duration: number;
      startScale: number;
      endScale: number;
      startOpacity: number;
    }> = [];

    const pulseRingGeometryBase = (() => {
      const curve = new THREE.EllipseCurve(0, 0, 1, 1, 0, Math.PI * 2);
      const pts = curve.getPoints(96).map((p) => new THREE.Vector3(p.x, p.y, 0));
      return new THREE.BufferGeometry().setFromPoints(pts);
    })();

    function spawnPulse(opts: Omit<Pulse, "ring" | "material" | "geometry">) {
      const material = new THREE.LineBasicMaterial({
        color: 0x8b5cf6,
        transparent: true,
        opacity: opts.startOpacity,
      });
      const geometry = pulseRingGeometryBase.clone();
      const ring = new THREE.LineLoop(geometry, material);
      ring.scale.set(opts.startScale, opts.startScale, opts.startScale);
      ring.rotation.x = 1.1;
      group.add(ring);
      liveRings.push({ ring, material, geometry, ...opts });
    }

    let frame = 0;
    let lastIdlePulse = performance.now();
    let mounted = true;

    function animate() {
      if (!mounted) return;
      if (!reducedMotion) {
        group.rotation.y += 0.0016;
        group.rotation.x += (pointerY - group.rotation.x) * 0.015;
        group.rotation.z += (pointerX - group.rotation.z) * 0.015;
        core.rotation.x += 0.004;
        core.rotation.y -= 0.003;
        particles.rotation.y -= 0.0008;
        nodes.forEach((node, i) => {
          node.scale.setScalar(1 + Math.sin(Date.now() * 0.0016 + i) * 0.14);
        });
      }

      const now = performance.now();

      while (pulseQueueRef.current.length > 0) {
        const next = pulseQueueRef.current.shift();
        if (next) spawnPulse(next);
      }

      if (!reducedMotion && now - lastIdlePulse > 4200) {
        lastIdlePulse = now;
        spawnPulse({
          bornAt: now,
          duration: 1600,
          startScale: 0.7,
          endScale: 2.0,
          startOpacity: 0.38,
        });
      }

      for (let i = liveRings.length - 1; i >= 0; i -= 1) {
        const r = liveRings[i];
        const t = (now - r.bornAt) / r.duration;
        if (t >= 1) {
          group.remove(r.ring);
          r.geometry.dispose();
          r.material.dispose();
          liveRings.splice(i, 1);
          continue;
        }
        const eased = 1 - Math.pow(1 - t, 3);
        const scale = r.startScale + (r.endScale - r.startScale) * eased;
        r.ring.scale.set(scale, scale, scale);
        r.material.opacity = r.startOpacity * (1 - eased);
      }

      renderer.render(scene, camera);
      frame = window.requestAnimationFrame(animate);
    }

    animate();

    return () => {
      renderingRef.current = false;
      mounted = false;
      window.cancelAnimationFrame(frame);
      container.removeEventListener("pointermove", handlePointer);
      resizeObserver.disconnect();
      liveRings.forEach((r) => {
        group.remove(r.ring);
        r.geometry.dispose();
        r.material.dispose();
      });
      pulseRingGeometryBase.dispose();
      ringGeometries.forEach((g) => g.dispose());
      core.geometry.dispose();
      (core.material as THREE.Material).dispose();
      ringMaterial.dispose();
      particleGeometry.dispose();
      particleMaterial.dispose();
      nodeGeometry.dispose();
      nodeMaterial.dispose();
      renderer.dispose();
    };
  }, []);

  return (
    <div ref={containerRef} className={className} role="img" aria-label={ariaLabel}>
      {fallback ? <div className="orbital-fallback" data-testid="orbital-fallback" aria-hidden="true">
        <span className="orbital-fallback-ring orbital-fallback-ring-one" />
        <span className="orbital-fallback-ring orbital-fallback-ring-two" />
        <span className="orbital-fallback-core" />
      </div> : <canvas ref={canvasRef} className="block h-full w-full" />}
    </div>
  );
});
