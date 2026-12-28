import { encode } from 'uqr';
import { useMemo } from 'react';
import { useRoom } from './device.ts';

/** The address to join at, as text and as a QR code. */
export function JoinCode() {
  const { joinUrl } = useRoom().library;
  if (!joinUrl) return null;
  return (
    <section className="join">
      <QrCode text={joinUrl} />
      <p>
        Scan to join, or open <strong>{joinUrl.replace(/^http:\/\/|\/$/g, '')}</strong>
      </p>
    </section>
  );
}

function QrCode({ text }: { text: string }) {
  const { size, path } = useMemo(() => {
    const { size, data } = encode(text, { border: 4 });
    const cells = data.flatMap((row, y) =>
      row.flatMap((dark, x) => (dark ? [`M${x} ${y}h1v1h-1z`] : [])),
    );
    return { size, path: cells.join('') };
  }, [text]);
  return (
    <svg
      className="qr"
      viewBox={`0 0 ${size} ${size}`}
      shapeRendering="crispEdges"
      role="img"
      aria-label={`QR code for ${text}`}
    >
      {/* Plain black on white, whatever the theme, so that every phone can read it. */}
      <rect width={size} height={size} fill="#fff" />
      <path d={path} fill="#000" />
    </svg>
  );
}
