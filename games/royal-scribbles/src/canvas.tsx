import { useStream } from '@kingdom-party/sdk/client';
import { Button } from '@kingdom-party/ui';
import { useEffect, useRef, useState, type PointerEvent, type RefObject } from 'react';
import { linesFrom, MAX_NUMBERS, PAPER, type Ink, type Line } from './drawing.ts';
import type game from './index.ts';

const WIDTHS: Record<Line['pen'], number> = { thin: 8, thick: 28, eraser: 70 };
/** Closer points than this look the same, and only cost time to send. */
const NEAR = 4;
const SEND_EVERY_MS = 30;

const paper = {
  display: 'block',
  width: 'min(100%, 70vh)',
  aspectRatio: '1',
  border: '2px solid var(--ink)',
  background: 'var(--parchment)',
} as const;

function paint(canvas: HTMLCanvasElement, lines: readonly Line[]): void {
  const context = canvas.getContext('2d');
  if (!context) return;
  const style = getComputedStyle(canvas);
  for (const { color, pen, points } of lines) {
    context.globalCompositeOperation = pen === 'eraser' ? 'destination-out' : 'source-over';
    const ink = style.getPropertyValue(`--${color}`).trim() || 'black';
    context.beginPath();
    if (points.length === 2) {
      // A line without length would not show.
      context.fillStyle = ink;
      context.arc(points[0]!, points[1]!, WIDTHS[pen] / 2, 0, 2 * Math.PI);
      context.fill();
      continue;
    }
    context.strokeStyle = ink;
    context.lineWidth = WIDTHS[pen];
    context.lineCap = context.lineJoin = 'round';
    context.moveTo(points[0]!, points[1]!);
    for (let i = 2; i < points.length; i += 2) context.lineTo(points[i]!, points[i + 1]!);
    context.stroke();
  }
}
function repaint(canvas: HTMLCanvasElement, lines: readonly Line[]): void {
  canvas.getContext('2d')?.clearRect(0, 0, PAPER, PAPER);
  paint(canvas, lines);
}

/** A finished drawing. */
export function Finished({ lines }: { lines: readonly Line[] }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (canvas.current) repaint(canvas.current, lines);
  }, [lines]);
  return <Paper canvas={canvas} label="The finished drawing" />;
}

/** The drawing in progress. */
export function Live() {
  const canvas = useLive();
  return <Paper canvas={canvas} label="The drawing" />;
}

function Paper({ canvas, label }: { canvas: RefObject<HTMLCanvasElement | null>; label: string }) {
  return (
    <canvas ref={canvas} width={PAPER} height={PAPER} role="img" aria-label={label} style={paper} />
  );
}

/** Keeps a canvas in step with what has been streamed. */
function useLive(): RefObject<HTMLCanvasElement | null> {
  const { chunks } = useStream<typeof game>();
  const canvas = useRef<HTMLCanvasElement>(null);
  const painted = useRef(0);
  useEffect(() => {
    if (!canvas.current) return;
    const inks = chunks.map(({ data }) => data);
    const fresh = inks.slice(painted.current);
    // Usually there is only a little more. Anything else means starting over.
    if (inks.length < painted.current || fresh.some((ink) => 'do' in ink)) {
      repaint(canvas.current, linesFrom(inks));
    } else {
      paint(canvas.current, fresh as Line[]);
    }
    painted.current = inks.length;
  }, [chunks]);
  return canvas;
}

interface Box {
  left: number;
  top: number;
  size: number;
}
/** Where the paper is on the screen, without its border. */
function insideOf(canvas: HTMLCanvasElement): Box {
  const { left, top } = canvas.getBoundingClientRect();
  return {
    left: left + canvas.clientLeft,
    top: top + canvas.clientTop,
    size: canvas.clientWidth,
  };
}

export interface PadProps {
  color: Line['color'];
  pen: Line['pen'];
  disabled: boolean;
}
/** The artist's paper. A line is sent in pieces while the finger moves. */
export function Pad({ color, pen, disabled }: PadProps) {
  const { chunks, stream } = useStream<typeof game>();
  const canvas = useLive();
  const line = useRef<{ pointer: number; stroke: number; points: number[]; sent: boolean }>(null);
  const waiting = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [full, setFull] = useState(false);
  useEffect(() => () => clearTimeout(waiting.current), []);

  const send = async (ink: Ink) => {
    if ((await stream(ink)) === 'stream-full') setFull(true);
  };
  const flush = () => {
    clearTimeout(waiting.current);
    waiting.current = undefined;
    const now = line.current;
    if (!now || (now.sent && now.points.length <= 2)) return;
    void send({ stroke: now.stroke, color, pen, points: now.points });
    line.current = { ...now, points: now.points.slice(-2), sent: true };
  };
  const add = (event: { clientX: number; clientY: number }, paperNow: Box) => {
    const now = line.current;
    if (!now) return;
    const place = (at: number, start: number, size: number) =>
      Math.min(PAPER, Math.max(0, Math.round(((at - start) / size) * PAPER)));
    const x = place(event.clientX, paperNow.left, paperNow.size);
    const y = place(event.clientY, paperNow.top, paperNow.size);
    const [lastX, lastY] = now.points.slice(-2);
    if (lastX !== undefined && Math.hypot(x - lastX, y - lastY!) < NEAR) return;
    now.points.push(x, y);
    if (now.points.length >= MAX_NUMBERS) flush();
  };

  const start = (event: PointerEvent<HTMLCanvasElement>) => {
    if (disabled || line.current || event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const strokes = chunks.map(({ data }) => ('do' in data ? -1 : data.stroke));
    const stroke = Math.max(-1, ...strokes) + 1;
    line.current = { pointer: event.pointerId, stroke, points: [], sent: false };
    add(event, insideOf(event.currentTarget));
    flush();
  };
  const move = (event: PointerEvent<HTMLCanvasElement>) => {
    if (line.current?.pointer !== event.pointerId) return;
    const box = insideOf(event.currentTarget);
    const steps = event.nativeEvent.getCoalescedEvents?.() ?? [];
    for (const step of steps.length > 0 ? steps : [event]) add(step, box);
    waiting.current ??= setTimeout(flush, SEND_EVERY_MS);
  };
  const stop = (event: PointerEvent<HTMLCanvasElement>) => {
    if (line.current?.pointer !== event.pointerId) return;
    flush();
    line.current = null;
  };

  return (
    <>
      {full && <p role="alert">You are out of ink for this drawing.</p>}
      <canvas
        ref={canvas}
        width={PAPER}
        height={PAPER}
        role="img"
        aria-label="Your paper"
        // Otherwise a finger would scroll the page.
        style={{ ...paper, touchAction: 'none', cursor: 'crosshair' }}
        onPointerDown={start}
        onPointerMove={move}
        onPointerUp={stop}
        onPointerCancel={stop}
      />
      <div style={{ display: 'flex', gap: '0.5rem', margin: '0.5rem 0' }}>
        <Button disabled={disabled} onClick={() => void send({ do: 'undo' })}>
          Undo
        </Button>
        <Button disabled={disabled} onClick={() => void send({ do: 'clear' })}>
          Clear
        </Button>
      </div>
    </>
  );
}
