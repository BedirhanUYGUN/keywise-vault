(() => {
  const demo = document.querySelector('[data-agent-demo]');
  if (!demo) return;

  const sceneStarts = [0, 4500, 9000, 14000];
  const duration = 19000;
  const scenes = sceneStarts.map((_, index) => ({
    button: demo.querySelector(`[data-demo-step="${index}"]`),
    panel: demo.querySelector(`[data-step-panel="${index}"]`),
  }));
  const stage = demo.querySelector('.film-stage');
  const play = demo.querySelector('[data-demo-play]');
  const playLabel = play?.querySelector('[data-demo-play-label]');
  const restart = demo.querySelector('[data-demo-restart]');
  const status = demo.querySelector('[data-demo-status]');
  const controls = demo.querySelector('[data-demo-controls]');
  if (!playLabel || !restart || !status || scenes.some(({ button, panel }) => !button || !panel)) return;

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const visibilityThreshold = 0.4;
  let canAutoplay = true;
  let stageVisible = false;
  let elapsed = 0;
  let activeScene = -1;
  let startedAt;
  let frame;

  function showScene(index) {
    const isInitialScene = activeScene === -1;
    activeScene = index;
    demo.dataset.demoActive = String(index);
    scenes.forEach(({ button, panel }, sceneIndex) => {
      const isCurrent = sceneIndex === index;
      button.setAttribute('aria-pressed', String(isCurrent));
      button.dataset.stepState = isCurrent ? 'current' : sceneIndex < index ? 'complete' : 'pending';
      panel.hidden = !isCurrent;
    });

    if (!isInitialScene) {
      const button = scenes[index].button;
      status.textContent = button.dataset.stepStatus || button.textContent.trim();
    }
  }

  function seek(milliseconds) {
    elapsed = Math.min(duration, Math.max(0, milliseconds));
    const index = sceneStarts.findLastIndex(start => elapsed >= start);
    if (index !== activeScene) showScene(index);
  }

  function renderPlayback() {
    const isPlaying = startedAt !== undefined;
    const finished = elapsed === duration;
    const focusedControl = document.activeElement;
    demo.toggleAttribute('data-demo-playing', isPlaying);
    play.hidden = reducedMotion.matches || finished;
    restart.hidden = reducedMotion.matches || !finished;
    playLabel.textContent = isPlaying ? 'Duraklat' : elapsed ? 'Oynatmayı sürdür' : 'Akışı oynat';

    if ((focusedControl === play && play.hidden) || (focusedControl === restart && restart.hidden)) {
      const nextControl = reducedMotion.matches ? scenes[activeScene].button : finished ? restart : play;
      nextControl.focus({ preventScroll: true });
    }
  }

  function pause() {
    if (startedAt !== undefined) {
      seek(window.performance.now() - startedAt);
      window.cancelAnimationFrame(frame);
      startedAt = undefined;
    }
    renderPlayback();
  }

  function advance(timestamp) {
    seek(timestamp - startedAt);
    if (elapsed === duration) {
      pause();
      return;
    }
    frame = window.requestAnimationFrame(advance);
  }

  function startPlayback() {
    if (reducedMotion.matches || document.hidden || startedAt !== undefined) return;
    canAutoplay = false;
    if (elapsed === duration) seek(0);
    startedAt = window.performance.now() - elapsed;
    frame = window.requestAnimationFrame(advance);
    renderPlayback();
  }

  function maybeAutoplay() {
    if (canAutoplay && stageVisible) startPlayback();
  }

  scenes.forEach(({ button }, index) => {
    button.addEventListener('click', () => {
      canAutoplay = false;
      pause();
      seek(sceneStarts[index]);
      renderPlayback();
    });
  });

  play.addEventListener('click', () => {
    if (startedAt !== undefined) pause();
    else startPlayback();
  });
  restart.addEventListener('click', startPlayback);

  reducedMotion.addEventListener('change', pause);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pause();
    else maybeAutoplay();
  });
  window.addEventListener('pagehide', pause);

  if (controls) controls.hidden = false;
  seek(0);
  renderPlayback();

  if (stage && typeof window.IntersectionObserver === 'function') {
    const observer = new window.IntersectionObserver(([entry]) => {
      stageVisible = entry.intersectionRatio >= visibilityThreshold;
      if (entry.isIntersecting) maybeAutoplay();
      else pause();
    }, { threshold: visibilityThreshold });
    observer.observe(stage);
  }
})();
