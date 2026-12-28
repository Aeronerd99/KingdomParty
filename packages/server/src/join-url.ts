/** The address for the QR code, or null if the setting is missing or unusable. */
export function parseJoinUrl(setting: string | undefined): string | null {
  const text = setting?.trim();
  if (!text) return null;
  const address = text.includes('://') ? text : `http://${text}`;
  if (!URL.canParse(address)) return null;
  const { protocol, origin } = new URL(address);
  return protocol === 'http:' || protocol === 'https:' ? `${origin}/` : null;
}
