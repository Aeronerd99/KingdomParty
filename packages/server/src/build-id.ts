import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

/** Changes whenever the built pages do. Files in assets/ already have a hash in their names. */
export function hashPages(webRoot: string): string {
  const hash = createHash('sha256');
  const platform = path.join(webRoot, 'platform');
  const files = [
    path.join(webRoot, 'index.html'),
    ...(existsSync(platform)
      ? readdirSync(platform)
          .sort()
          .map((name) => path.join(platform, name))
      : []),
  ];
  for (const file of files) if (existsSync(file)) hash.update(readFileSync(file));
  return hash.digest('hex').slice(0, 12);
}
