import { useEffect, useRef } from 'react';

/** One flake for this many pixels of art. */
const AREA_PER_FLAKE = 450;
/** From far to near: how large, how fast in pixels of art a second, and how solid. */
const DEPTHS = [
  { size: 1, speed: 16, alpha: 0.8 },
  { size: 2, speed: 24, alpha: 0.85 },
  { size: 3, speed: 33, alpha: 0.95 },
  { size: 4, speed: 44, alpha: 0.95 },
];
/** Few are near. */
const MIX = [0, 0, 0, 0, 1, 1, 1, 2, 2, 3];

interface Flake {
  /** Parts of the width and height, so that they stay spread out when the page changes size. */
  x: number;
  y: number;
  depth: number;
  sway: number;
}

/**
 * Snow falling over the scene and everyone in it, but behind the panels, so that text stays easy
 * to read. Drawn in pixels of art, like the scene. With reduced motion the flakes hang still.
 */
export function Snow() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const pen = canvas?.getContext('2d');
    if (!canvas || !pen) return;
    const still = matchMedia('(prefers-reduced-motion: reduce)');
    let flakes: Flake[] = [];
    let last: number | null = null;
    let frame = 0;

    const draw = (now: number) => {
      // After the page was hidden, go on from where the flakes were.
      const seconds = last === null ? 0 : Math.min((now - last) / 1000, 0.1);
      last = now;
      const { width, height } = canvas;
      const time = now / 1000;
      // The wind drops and picks up again, and now and then turns.
      const wind = 7 * Math.sin(time / 7) + 5 * Math.sin(time / 2.9);
      pen.clearRect(0, 0, width, height);
      pen.fillStyle = '#fff';
      for (const flake of flakes) {
        const { size, speed, alpha } = DEPTHS[flake.depth]!;
        const drift = (wind * speed) / 20 + 5 * Math.sin(time * 1.3 + flake.sway);
        flake.x = (flake.x + (drift * seconds) / width + 1) % 1;
        flake.y += (speed * seconds) / height;
        if (flake.y >= 1) {
          flake.y -= 1;
          flake.x = Math.random();
        }
        const x = Math.floor(flake.x * width);
        // From just above the page to just below it.
        const y = Math.floor(flake.y * (height + size)) - size;
        pen.globalAlpha = alpha;
        if (size < 3) {
          pen.fillRect(x, y, size, size);
        } else {
          // Without its corners, so that it looks round. In three parts that do not overlap.
          pen.fillRect(x + 1, y, size - 2, 1);
          pen.fillRect(x, y + 1, size, size - 2);
          pen.fillRect(x + 1, y + size - 1, size - 2, 1);
        }
      }
    };
    const run = (now: number) => {
      draw(now);
      frame = still.matches ? 0 : requestAnimationFrame(run);
    };
    const fit = () => {
      const { clientWidth } = document.documentElement;
      const zoom = Number(getComputedStyle(document.documentElement).getPropertyValue('--zoom'));
      canvas.width = Math.ceil(clientWidth / zoom);
      canvas.height = Math.ceil(window.innerHeight / zoom);
      canvas.style.width = `${canvas.width * zoom}px`;
      const wanted = Math.round((canvas.width * canvas.height) / AREA_PER_FLAKE);
      flakes = flakes.slice(0, wanted);
      while (flakes.length < wanted) flakes.push(newFlake(flakes.length));
      // Changing its size has wiped it.
      draw(performance.now());
    };
    const restart = () => {
      cancelAnimationFrame(frame);
      last = null;
      frame = requestAnimationFrame(run);
    };

    fit();
    restart();
    window.addEventListener('resize', fit);
    still.addEventListener('change', restart);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', fit);
      still.removeEventListener('change', restart);
    };
  }, []);
  return <canvas ref={ref} className="snow" aria-hidden="true" />;
}

const newFlake = (index: number): Flake => ({
  x: Math.random(),
  y: Math.random(),
  depth: MIX[index % MIX.length]!,
  sway: Math.random() * 2 * Math.PI,
});
