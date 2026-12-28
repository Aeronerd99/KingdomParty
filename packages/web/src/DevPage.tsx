/** One display and eight phones on one page, for "pnpm kp dev". */
export function DevPage() {
  return (
    <div className="dev">
      <iframe className="dev-host" title="Host display" src="/host" />
      {Array.from({ length: 8 }, (_, i) => (
        <iframe key={i} title={`Phone ${i + 1}`} src={`/?phone=${i + 1}`} />
      ))}
    </div>
  );
}
