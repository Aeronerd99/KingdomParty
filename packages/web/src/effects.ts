import { playSound } from './sound.ts';

/** The effects of docs/THEME.md. Each takes under two seconds and never catches a tap. */
const COLORS = ['gold', 'crimson', 'forest', 'parchment'];

type Frames = Keyframe[];
/** Something drawn over the page for a moment. */
function overlay(style: string, frames: Frames, options: KeyframeAnimationOptions): void {
  const layer = document.createElement('div');
  layer.className = 'effect';
  layer.setAttribute('aria-hidden', 'true');
  layer.style.cssText = style;
  document.body.append(layer);
  const remove = () => layer.remove();
  layer.animate(frames, options).finished.then(remove, remove);
}

const fade = () =>
  overlay('inset: 0; background: var(--ink)', [{ opacity: 0.7 }, { opacity: 0 }], {
    duration: 400,
  });

const effects: Record<string, () => void> = {
  /** A round opening in the dark, as in an old adventure game. */
  travel: () =>
    overlay(
      'left: 50%; top: 50%; border-radius: 50%; translate: -50% -50%; box-shadow: 0 0 0 200vmax var(--ink)',
      [
        { width: 0, height: 0 },
        { width: '150vmax', height: '150vmax' },
      ],
      { duration: 900, easing: 'steps(14)' },
    ),
  phase: () =>
    overlay('inset: 0; background: var(--ink)', [{ opacity: 0.7 }, { opacity: 0 }], {
      duration: 500,
      easing: 'steps(5)',
    }),
  reveal: () => {
    const shown = document.querySelector('.kp-reveal');
    if (!shown) return fade();
    const frames = [{ scale: 0.8 }, { scale: 1.05, offset: 0.7 }, { scale: 1 }];
    shown.animate(frames, { duration: 450, easing: 'ease-out' });
  },
  celebrate: () => {
    for (let i = 0; i < 48; i++) {
      const color = COLORS[i % COLORS.length];
      overlay(
        `left: ${Math.random() * 100}%; top: -1rem; width: 0.75rem; height: 0.75rem; background: var(--${color})`,
        [{ translate: '0 0' }, { translate: `${Math.random() * 8 - 4}rem 105vh` }],
        { duration: 900 + Math.random() * 900, easing: 'ease-in' },
      );
    }
  },
  defeat: () =>
    overlay(
      'inset: 0; box-shadow: inset 0 0 0 100vmax var(--crimson)',
      [{ opacity: 0.6 }, { opacity: 0 }],
      {
        duration: 900,
        easing: 'steps(6)',
      },
    ),
};

/** Plays an effect by name, with its sound. One without a look of its own, or without motion, is a fade. */
export function play(name: string): void {
  playSound(name);
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  (still ? fade : (effects[name] ?? fade))();
}
