// A device's connection to the server, for pages and test clients. Not for games.
import {
  PING_EVERY_MS,
  type ClientMessage,
  type LibraryMessage,
  type Refusal,
  type ServerMessage,
  type StateMessage,
  type StreamMessage,
} from './protocol.ts';

type Hello = { role: 'host' | 'display' } | { role: 'player'; token?: string };
export type Reply = Refusal | 'disconnected' | null;
/** A reply with the game’s own explanation, if it gave one. */
export interface Answer {
  reason: Reply;
  detail?: string | undefined;
}

/** Replaced, never changed, whenever anything in it does. */
export interface Snapshot {
  connected: boolean;
  /** The latest view. Kept while disconnected, so a page has something to show. */
  state: StateMessage | null;
  library: LibraryMessage | null;
  /** When "state" arrived, on this device's performance clock. */
  receivedAt: number;
}

/** Live input so far, in the step it belongs to. Replaced, never changed. */
export type Live = Pick<StreamMessage, 'game' | 'step' | 'chunks'>;

const RETRY_MS = [100, 250, 500, 1000];
/** After waking, how long an old connection gets to prove it still works. */
const PROVE_ALIVE_MS = 1000;
/** A connection that takes longer than this to give a view is abandoned. */
const CONNECT_WITHIN_MS = 3000;

/** Reconnects by itself, and returns to its seat with the token it was given. */
export class Client {
  snapshot: Snapshot = { connected: false, state: null, library: null, receivedAt: 0 };
  /** Apart from the snapshot, because it changes far more often than the page around it. */
  live: Live | null = null;
  readonly #url: string;
  readonly #hello: Hello;
  readonly #onToken: (token: string) => void;
  #socket: WebSocket | null = null;
  #closed = false;
  #failures = 0;
  #retry: ReturnType<typeof setTimeout> | undefined;
  #startedAt = 0;
  #lastHeard = 0;
  #nextRef = 1;
  readonly #replies = new Map<number, (answer: Answer) => void>();
  readonly #listeners = new Set<() => void>();
  /** What the server has passed on, and what this device sent that has not come back yet. */
  #received: Live | null = null;
  #sent: (Live & { ref: number })[] = [];
  readonly #liveListeners = new Set<() => void>();

  constructor(url: string, hello: Hello, onToken: (token: string) => void = () => {}) {
    this.#url = url;
    this.#hello = { ...hello };
    this.#onToken = onToken;
    this.#connect();
  }

  /** The current view, or null while disconnected. */
  get state(): StateMessage | null {
    return this.snapshot.connected ? this.snapshot.state : null;
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  readonly subscribeLive = (listener: () => void): (() => void) => {
    this.#liveListeners.add(listener);
    return () => this.#liveListeners.delete(listener);
  };

  /** Sends live input, and shows it on this device without waiting for it to come back. */
  async stream(game: number, step: string, data: unknown): Promise<Reply> {
    const ref = this.#nextRef;
    const seat = this.state?.you.seat;
    const reply = this.send({ type: 'stream', step, data });
    // Nothing was sent if there is no connection.
    if (!seat || this.#nextRef === ref) return reply;
    this.#sent.push({ ref, game, step, chunks: [{ seat, data }] });
    this.#updateLive();
    const reason = await reply;
    if (reason) this.#forget(ref);
    return reason;
  }

  #forget(ref: number): void {
    this.#sent = this.#sent.filter((each) => each.ref !== ref);
    this.#updateLive();
  }

  #updateLive(): void {
    const latest = this.#sent.at(-1) ?? this.#received;
    const here = (live: Live | null) => live?.game === latest?.game && live?.step === latest?.step;
    this.live = latest && {
      game: latest.game,
      step: latest.step,
      chunks: [
        ...((here(this.#received) && this.#received?.chunks) || []),
        ...this.#sent.filter(here).flatMap(({ chunks }) => chunks),
      ],
    };
    for (const listener of [...this.#liveListeners]) listener();
  }

  /** Resolves to null if the server accepts, otherwise to the reason. */
  async send(message: ClientMessage): Promise<Reply> {
    return (await this.ask(message)).reason;
  }

  ask(message: ClientMessage): Promise<Answer> {
    const socket = this.#socket;
    if (socket?.readyState !== WebSocket.OPEN) return Promise.resolve({ reason: 'disconnected' });
    const ref = this.#nextRef++;
    return new Promise((resolve) => {
      this.#replies.set(ref, resolve);
      socket.send(JSON.stringify({ ...message, ref }));
    });
  }

  /** Waits for a view that satisfies the test. */
  until(test: (state: StateMessage) => boolean, timeoutMs = 5000): Promise<StateMessage> {
    return new Promise((resolve, reject) => {
      const check = () => {
        const { state } = this;
        if (!state || !test(state)) return;
        finish();
        resolve(state);
      };
      const timeout = setTimeout(() => {
        finish();
        reject(new Error(`Timed out waiting. Last view: ${JSON.stringify(this.state)}`));
      }, timeoutMs);
      const stop = this.subscribe(check);
      const finish = () => {
        clearTimeout(timeout);
        stop();
      };
      check();
    });
  }

  /** Call when a page becomes visible: its connection may have died while it slept. */
  wake(): void {
    if (this.#closed) return;
    const socket = this.#socket;
    if (!socket) {
      clearTimeout(this.#retry);
      this.#connect();
      return;
    }
    if (!this.snapshot.connected) {
      // Still trying. Start afresh unless that has only just begun.
      if (performance.now() - this.#startedAt < PROVE_ALIVE_MS) return;
      this.drop();
      clearTimeout(this.#retry);
      this.#connect();
      return;
    }
    const asked = performance.now();
    void this.send({ type: 'ping' });
    setTimeout(() => {
      if (socket === this.#socket && this.#lastHeard < asked) this.drop();
    }, PROVE_ALIVE_MS);
  }

  /** Loses the connection, as a phone does; it comes back by itself. */
  drop(): void {
    const socket = this.#socket;
    if (!socket) return;
    this.#socket = null;
    socket.close();
    for (const resolve of this.#replies.values()) resolve({ reason: 'disconnected' });
    this.#replies.clear();
    this.#sent = [];
    this.#update({ connected: false });
    if (this.#closed) return;
    const wait = RETRY_MS[Math.min(this.#failures++, RETRY_MS.length - 1)];
    this.#retry = setTimeout(() => this.#connect(), wait);
  }

  close(): void {
    this.#closed = true;
    clearTimeout(this.#retry);
    this.drop();
  }

  #connect(): void {
    const socket = new WebSocket(this.#url);
    this.#socket = socket;
    this.#startedAt = performance.now();
    const givingUp = setTimeout(() => {
      if (socket === this.#socket && !this.snapshot.connected) this.drop();
    }, CONNECT_WITHIN_MS);
    const pinging = setInterval(() => {
      if (socket.readyState !== WebSocket.OPEN) return;
      // Every ping is answered, so two silent rounds mean the connection is dead.
      if (performance.now() - this.#lastHeard > PING_EVERY_MS * 2.5) this.drop();
      else void this.send({ type: 'ping' });
    }, PING_EVERY_MS);
    socket.addEventListener('open', () => {
      this.#lastHeard = performance.now();
      void this.send({ type: 'hello', ...this.#hello });
    });
    socket.addEventListener('message', ({ data }) => {
      if (socket === this.#socket) this.#receive(JSON.parse(String(data)) as ServerMessage);
    });
    socket.addEventListener('close', () => {
      clearInterval(pinging);
      clearTimeout(givingUp);
      if (socket === this.#socket) this.drop();
    });
    // A "close" event always follows.
    socket.addEventListener('error', () => {});
  }

  #receive(message: ServerMessage): void {
    this.#lastHeard = performance.now();
    switch (message.type) {
      case 'state':
        this.#failures = 0;
        this.#update({ connected: true, state: message, receivedAt: this.#lastHeard });
        break;
      case 'library':
        this.#update({ library: message });
        break;
      case 'stream': {
        const { game, step, chunks, all, ref } = message;
        const before = this.#received;
        const more = !all && before?.game === game && before.step === step;
        this.#received = { game, step, chunks: more ? [...before.chunks, ...chunks] : chunks };
        this.#sent = this.#sent.filter((each) => each.ref !== ref);
        this.#updateLive();
        break;
      }
      case 'welcome':
        if (this.#hello.role === 'player') this.#hello.token = message.token;
        this.#onToken(message.token);
        break;
      case 'ok':
      case 'refused': {
        const ref = message.ref ?? 0;
        this.#replies.get(ref)?.(
          message.type === 'ok'
            ? { reason: null }
            : { reason: message.reason, detail: message.detail },
        );
        this.#replies.delete(ref);
        break;
      }
      case 'pong':
    }
  }

  #update(change: Partial<Snapshot>): void {
    this.snapshot = { ...this.snapshot, ...change };
    for (const listener of [...this.#listeners]) listener();
  }
}
