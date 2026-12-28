import { execFile, spawn, type ChildProcess } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';

export const REPOSITORY = path.resolve(import.meta.dirname, '../../..');
export const SERVER = path.join(REPOSITORY, 'packages/server/src/main.ts');

const KP = path.join(REPOSITORY, 'packages/harness/src/kp.ts');

/** Runs "kp pack" as a person would, and returns the unzipped game's folder. */
export async function kpPack(source: string, outDir: string): Promise<string> {
  const { stdout } = await promisify(execFile)(process.execPath, [KP, 'pack', source, outDir]);
  const file = /^Packed (.+)\.kpgame$/m.exec(stdout)?.[1];
  if (!file) throw new Error(stdout);
  return file;
}

export interface ServerOptions {
  dataDir: string;
  /** Any free port unless given. */
  port?: number;
  builtInGames?: string;
  addedGames?: string;
  publicUrl?: string;
  webRoot?: string;
}

/** The real server, as its own process. */
export class TestServer {
  readonly port: number;
  readonly #process: ChildProcess;

  private constructor(process: ChildProcess, port: number) {
    this.#process = process;
    this.port = port;
  }

  /** Resolves once the server is listening. */
  static async start(options: ServerOptions): Promise<TestServer> {
    const { dataDir, port = 0, builtInGames, addedGames, publicUrl = '', webRoot } = options;
    const child = spawn(process.execPath, [SERVER], {
      env: {
        ...process.env,
        PORT: port === 0 ? '0' : String(port),
        DATA_DIR: dataDir,
        PUBLIC_URL: publicUrl,
        GAMES_DIR: addedGames ?? path.join(dataDir, 'no-games'),
        ...(webRoot && { WEB_ROOT: webRoot }),
        ...(builtInGames && { BUILT_IN_GAMES_DIR: builtInGames }),
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    const listening = await new Promise<number>((resolve, reject) => {
      const read = (chunk: Buffer) => {
        output += chunk.toString();
        const match = /listening at http:\/\/[^:]+:(\d+)/.exec(output);
        if (match) resolve(Number(match[1]));
      };
      child.stdout.on('data', read);
      child.stderr.on('data', read);
      child.once('exit', () => reject(new Error(`The server stopped:\n${output}`)));
    });
    return new TestServer(child, listening);
  }

  /** Stops it with no warning, as a power cut would. */
  async kill(): Promise<void> {
    const child = this.#process;
    if (child.exitCode !== null || child.signalCode !== null) return;
    const gone = new Promise((resolve) => child.once('exit', resolve));
    child.kill('SIGKILL');
    await gone;
  }
}
