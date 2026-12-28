// What a drawing is made of. Used by both the rules and the screens.
import { z } from '@kingdom-party/sdk';

/** The paper is this many units wide and high, whatever the screen. */
export const PAPER = 1000;
/** The most numbers in one piece of a line: an x and a y for each point. */
export const MAX_NUMBERS = 400;
export const COLORS = ['ink', 'crimson', 'gold', 'forest', 'night', 'stone'] as const;
export const PENS = ['thin', 'thick', 'eraser'] as const;

const LineSchema = z.object({
  /** The same for every piece of one line. */
  stroke: z.int().min(0),
  color: z.enum(COLORS),
  pen: z.enum(PENS),
  /** x, y, x, y and so on. Each piece starts where the one before ended. */
  points: z
    .array(z.int().min(0).max(PAPER))
    .min(2)
    .max(MAX_NUMBERS)
    .refine(({ length }) => length % 2 === 0, 'Every x needs a y'),
});
export type Line = z.output<typeof LineSchema>;

/** One thing the artist does. */
export const InkSchema = z.union([LineSchema, z.object({ do: z.enum(['undo', 'clear']) })]);
export type Ink = z.output<typeof InkSchema>;

/** What is left on the paper after all of this. */
export function linesFrom(inks: readonly Ink[]): Line[] {
  let lines: Line[] = [];
  for (const ink of inks) {
    if (!('do' in ink)) {
      const last = lines.at(-1);
      if (last?.stroke === ink.stroke) last.points.push(...ink.points.slice(2));
      else lines.push({ ...ink, points: [...ink.points] });
    } else if (ink.do === 'clear') {
      lines = [];
    } else {
      lines.pop();
    }
  }
  return lines;
}
