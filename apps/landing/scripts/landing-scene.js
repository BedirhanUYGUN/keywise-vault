(function () {
  const roleData = {
    admin: [
      ["Proje görüntüleme", "allow", "İzinli"],
      ["Key listeleme", "allow", "İzinli"],
      ["Erişim / kopyalama", "allow", "İzinli"],
      ["Key oluşturma", "allow", "İzinli"],
      ["Key silme", "allow", "İzinli"],
      ["Import / export", "allow", "İzinli"],
      ["Audit log görüntüleme", "allow", "İzinli"],
      ["Kullanıcı yönetimi", "allow", "İzinli"],
    ],
    member: [
      ["Proje görüntüleme", "allow", "İzinli"],
      ["Key listeleme", "allow", "İzinli"],
      ["Erişim / kopyalama", "allow", "İzinli"],
      ["Key oluşturma", "allow", "İzinli"],
      ["Key silme", "block", "Engelli"],
      ["Import / export", "allow", "İzinli"],
      ["Audit log görüntüleme", "block", "Engelli"],
      ["Kullanıcı yönetimi", "block", "Engelli"],
    ],
    viewer: [
      ["Proje görüntüleme", "allow", "İzinli"],
      ["Key listeleme", "allow", "İzinli"],
      ["Erişim / kopyalama", "limit", "Policy"],
      ["Key oluşturma", "block", "Engelli"],
      ["Key silme", "block", "Engelli"],
      ["Import / export", "block", "Engelli"],
      ["Audit log görüntüleme", "block", "Engelli"],
      ["Kullanıcı yönetimi", "block", "Engelli"],
    ],
  };

  const matrix = document.querySelector("#roleMatrix");
  const tabs = Array.from(document.querySelectorAll(".role-tab"));

  function renderRole(role) {
    if (!matrix) return;
    matrix.innerHTML = roleData[role]
      .map(([label, state, text]) => (
        `<div class="matrix-row">
          <span>${label}</span>
          <strong class="state ${state}">${text}</strong>
        </div>`
      ))
      .join("");
  }

  tabs.forEach((tab) => {
    tab.addEventListener("click", () => {
      tabs.forEach((item) => item.classList.toggle("active", item === tab));
      renderRole(tab.dataset.role);
    });
  });

  renderRole("admin");

  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const graphCanvas = document.querySelector("#accessGraph");
  const rainCanvas = document.querySelector("#binaryRain");
  const sceneRoot = document.querySelector(".hero-scene");

  function sizeCanvas(canvas) {
    const rect = sceneRoot.getBoundingClientRect();
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.floor(rect.width * ratio));
    canvas.height = Math.max(1, Math.floor(rect.height * ratio));
    canvas.style.width = `${rect.width}px`;
    canvas.style.height = `${rect.height}px`;
    return { width: rect.width, height: rect.height, ratio };
  }

  function startBinaryRain() {
    if (!rainCanvas || !sceneRoot) return;
    const ctx = rainCanvas.getContext("2d");
    const glyphs = ["0", "1", "0", "1", "0", "1", "▣", "▥"];
    let columns = [];
    let metrics = sizeCanvas(rainCanvas);

    function resetColumns() {
      metrics = sizeCanvas(rainCanvas);
      const count = Math.ceil(metrics.width / 22);
      columns = Array.from({ length: count }, (_, index) => ({
        x: index * 22 + Math.random() * 8,
        y: Math.random() * -metrics.height,
        speed: 0.45 + Math.random() * 1.1,
        phase: Math.random() * 100,
      }));
    }

    function draw() {
      const { width, height, ratio } = metrics;
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.clearRect(0, 0, width, height);
      ctx.font = "700 15px ui-monospace, Consolas, monospace";
      ctx.textAlign = "center";

      for (const column of columns) {
        for (let row = 0; row < 18; row += 1) {
          const y = column.y - row * 28;
          if (y < -30 || y > height + 30) continue;
          const opacity = Math.max(0, 0.72 - row * 0.04);
          const lockZone = Math.sin((column.phase + row) * 0.6) > 0.72;
          ctx.fillStyle = lockZone
            ? `oklch(70% 0.22 282 / ${opacity})`
            : `oklch(66% 0.2 247 / ${opacity})`;
          ctx.fillText(lockZone ? "▣" : glyphs[(row + Math.floor(column.phase)) % glyphs.length], column.x, y);
        }

        if (!reducedMotion) {
          column.y += column.speed;
          column.phase += 0.025;
          if (column.y > height + 520) {
            column.y = Math.random() * -260;
          }
        }
      }

      window.requestAnimationFrame(draw);
    }

    resetColumns();
    window.addEventListener("resize", resetColumns);
    draw();
  }

  function startAccessGraph() {
    if (!graphCanvas || !sceneRoot) return;

    const THREE = window.THREE;
    if (!THREE) {
      window.__landingScene = { three: false, fallback: true };
      return;
    }
    window.__landingScene = { three: true, fallback: false };

    const renderer = new THREE.WebGLRenderer({
      canvas: graphCanvas,
      alpha: true,
      antialias: true,
      powerPreference: "high-performance",
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(46, 1, 0.1, 100);
    camera.position.set(0, 0.6, 8);

    const group = new THREE.Group();
    scene.add(group);

    const core = new THREE.Mesh(
      new THREE.IcosahedronGeometry(1.05, 2),
      new THREE.MeshBasicMaterial({
        color: 0x6f63ff,
        wireframe: true,
        transparent: true,
        opacity: 0.72,
      })
    );
    group.add(core);

    const ringMaterial = new THREE.LineBasicMaterial({
      color: 0x8a74ff,
      transparent: true,
      opacity: 0.28,
    });

    [1.75, 2.55, 3.35].forEach((radius, index) => {
      const curve = new THREE.EllipseCurve(0, 0, radius, radius * (0.54 + index * 0.03), 0, Math.PI * 2);
      const points = curve.getPoints(128).map((point) => new THREE.Vector3(point.x, point.y, 0));
      const geometry = new THREE.BufferGeometry().setFromPoints(points);
      const ring = new THREE.LineLoop(geometry, ringMaterial);
      ring.rotation.x = 0.78 + index * 0.15;
      ring.rotation.z = index * 0.6;
      group.add(ring);
    });

    const particleCount = 520;
    const positions = new Float32Array(particleCount * 3);
    for (let index = 0; index < particleCount; index += 1) {
      const radius = 1.6 + Math.random() * 4.2;
      const angle = Math.random() * Math.PI * 2;
      positions[index * 3] = Math.cos(angle) * radius;
      positions[index * 3 + 1] = (Math.random() - 0.5) * 4.8;
      positions[index * 3 + 2] = Math.sin(angle) * radius * 0.62;
    }
    const particleGeometry = new THREE.BufferGeometry();
    particleGeometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    const particles = new THREE.Points(
      particleGeometry,
      new THREE.PointsMaterial({
        color: 0x82a2ff,
        size: 0.035,
        transparent: true,
        opacity: 0.62,
      })
    );
    group.add(particles);

    const nodeMaterial = new THREE.MeshBasicMaterial({ color: 0xa173ff, transparent: true, opacity: 0.82 });
    const nodeGeometry = new THREE.BoxGeometry(0.17, 0.17, 0.17);
    const nodes = [];
    for (let index = 0; index < 18; index += 1) {
      const angle = (index / 18) * Math.PI * 2;
      const node = new THREE.Mesh(nodeGeometry, nodeMaterial);
      node.position.set(Math.cos(angle) * 2.8, Math.sin(angle * 1.5) * 1.15, Math.sin(angle) * 1.45);
      nodes.push(node);
      group.add(node);
    }

    let pointerX = 0;
    let pointerY = 0;
    window.addEventListener("pointermove", (event) => {
      pointerX = (event.clientX / window.innerWidth - 0.5) * 0.4;
      pointerY = (event.clientY / window.innerHeight - 0.5) * 0.4;
    });

    function resize() {
      const rect = sceneRoot.getBoundingClientRect();
      camera.aspect = rect.width / rect.height;
      camera.updateProjectionMatrix();
      renderer.setSize(rect.width, rect.height, false);
    }

    function animate() {
      if (!reducedMotion) {
        group.rotation.y += 0.0016;
        group.rotation.x += (pointerY - group.rotation.x) * 0.015;
        group.rotation.z += (pointerX - group.rotation.z) * 0.015;
        core.rotation.x += 0.004;
        core.rotation.y -= 0.003;
        particles.rotation.y -= 0.0008;
        nodes.forEach((node, index) => {
          node.scale.setScalar(1 + Math.sin(Date.now() * 0.0016 + index) * 0.14);
        });
      }
      renderer.render(scene, camera);
      window.requestAnimationFrame(animate);
    }

    resize();
    window.addEventListener("resize", resize);
    animate();
  }

  startBinaryRain();
  startAccessGraph();
})();
