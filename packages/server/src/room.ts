import { randomBytes, randomInt } from 'node:crypto';
import {
  checkChunk,
  dispatch,
  frameFor,
  memoryOf,
  restore,
  start,
  type GameDefinition,
  type Input,
  type Session,
  type StreamChunk,
} from '@kingdom-party/engine';
import {
  AWAY_AFTER_MS,
  CHARACTERS,
  ClientMessageSchema,
  EnvelopeSchema,
  type LibraryMessage,
  type Refusal,
  type ServerMessage,
  type StateMessage,
} from '@kingdom-party/sdk/protocol';
import type { z } from 'zod';
import { emptyParty, type Member, type Party } from './party.ts';
import { pointsFor } from './points.ts';
import type { Store } from './store.ts';

const LEAD_LOST_AFTER_MS = 60_000;
/** Ticks come far more often than this, so a longer gap means the computer slept. */
const SLEPT_AFTER_MS = 5_000;
/** For one step. It all goes into the snapshot if the game keeps it. */
const MAX_STREAM_BYTES = 256 * 1024;

type Message = z.output<typeof ClientMessageSchema>;
/** Why a message was refused, with the game’s own explanation if it gave one. */
type Refused = Refusal | { reason: Refusal; detail: string } | null;
type MessageOf<Type extends Message['type']> = Extract<Message, { type: Type }>;

export interface Connection {
  send(message: ServerMessage): void;
  close(): void;
}

/** One open connection. What it may do depends on its role and seat, never on its page. */
export interface Device {
  readonly connection: Connection;
  role: StateMessage['you']['role'] | null;
  seat: string | null;
  lastSeen: number;
}

export interface RoomOptions {
  games: ReadonlyMap<string, GameDefinition>;
  library: Omit<LibraryMessage, 'type'>;
  store: Store;
  now: () => number;
  /** Errors may quote secret game state, so they go to the server log only. */
  logError: (error: unknown, message: string) => void;
}

/** The party, its devices and the game being played. Knows nothing about networks. */
export class Room {
  readonly #options: RoomOptions;
  readonly #devices = new Set<Device>();
  /** When each member was last heard, and since when they have been here without a break. */
  readonly #presence = new Map<string, { lastSeen: number; since: number }>();
  #party: Party;
  #now: number;
  /** What has been streamed in the current step. Lost in a restart, by design. */
  #live: { game: number; step: string; chunks: StreamChunk[]; bytes: number } | null = null;
  /** Whether something changed that must be saved and sent out. */
  #changed = false;

  constructor(options: RoomOptions) {
    this.#options = options;
    this.#now = options.now();
    this.#party = this.#load();
    this.#party.members.forEach(({ seat }) => this.#arrive(seat));
    this.#publish();
  }

  connect(connection: Connection): Device {
    const device: Device = { connection, role: null, seat: null, lastSeen: this.#options.now() };
    this.#devices.add(device);
    return device;
  }

  /** The player keeps their seat, and counts as away only after a while. */
  disconnect(device: Device): void {
    this.#devices.delete(device);
    // The host page shows how many phones are connected.
    this.#changed = true;
  }

  /** Call several times a second. */
  tick(): void {
    this.#catchUp();
    this.#publish();
  }

  receive(device: Device, raw: string): void {
    // A device that was already dropped may still have messages in flight.
    if (!this.#devices.has(device)) return;
    this.#catchUp();
    if (!this.#devices.has(device)) return this.#publish();
    device.lastSeen = this.#now;
    if (device.seat) this.#hear(device.seat);

    const json = parseJson(raw);
    const ref = EnvelopeSchema.safeParse(json).data?.ref ?? null;
    const message = ClientMessageSchema.safeParse(json);
    const refusal = message.success ? this.#handle(device, message.data, ref) : 'invalid-message';
    this.#publish();
    device.connection.send(
      refusal
        ? { type: 'refused', ref, ...(typeof refusal === 'string' ? { reason: refusal } : refusal) }
        : { type: 'ok', ref },
    );
  }

  // --- What each message does. Returns the reason if it is refused. ---

  #handle(device: Device, message: Message, ref: number | null): Refused {
    switch (message.type) {
      case 'ping':
        device.connection.send({ type: 'pong' });
        return null;
      case 'hello':
        return this.#hello(device, message);
      case 'join':
      case 'claim':
        if (device.role !== 'player' || device.seat) return 'not-allowed';
        return message.type === 'join' ? this.#join(device, message) : this.#claim(device, message);
      case 'move':
        if (device.role !== 'player' || !device.seat) return 'not-allowed';
        return this.#play({ ...message, seat: device.seat });
      case 'stream':
        if (device.role !== 'player' || !device.seat) return 'not-allowed';
        return this.#stream(device, device.seat, message, ref);
      case 'resetScores':
      case 'newParty':
      case 'setWinter':
        return device.role === 'host' ? this.#command(message) : 'not-allowed';
      default:
        return this.#mayControl(device) ? this.#control(message) : 'not-allowed';
    }
  }

  #mayControl({ role, seat }: Device): boolean {
    return role === 'host' || (role === 'player' && seat !== null && seat === this.#party.lead);
  }

  #control(
    message: Exclude<
      Message,
      MessageOf<
        | 'ping'
        | 'hello'
        | 'join'
        | 'claim'
        | 'move'
        | 'stream'
        | 'resetScores'
        | 'newParty'
        | 'setWinter'
      >
    >,
  ): Refused {
    switch (message.type) {
      case 'startGame':
        return this.#startGame(message);
      case 'endGame':
        if (!this.#party.game) return 'no-game';
        if (message.number !== this.#party.gamesStarted) return 'wrong-game';
        this.#party.game = null;
        this.#changed = true;
        return null;
      case 'removePlayer':
        return this.#removePlayer(message.seat);
      case 'passLead':
        if (!this.#member(message.seat)) return 'unknown-seat';
        this.#party.lead = message.seat;
        this.#changed = true;
        return null;
      default:
        return this.#play(message);
    }
  }

  #hello(device: Device, message: MessageOf<'hello'>): Refusal | null {
    if (device.role) return 'not-allowed';
    device.role = message.role;
    const { games, problems, joinUrl, build } = this.#options.library;
    device.connection.send({
      type: 'library',
      games,
      problems: message.role === 'host' ? problems : [],
      joinUrl,
      build,
    });
    if (message.role === 'player' && message.token) {
      const member = this.#party.members.find(({ token }) => token === message.token);
      if (member) this.#sit(device, member);
    }
    // Always, because after a restart there may be less than this device remembers.
    const { game, gamesStarted } = this.#party;
    if (game) {
      const { step } = game.session.state;
      const { chunks } = this.#liveIn(gamesStarted, step);
      device.connection.send({ type: 'stream', game: gamesStarted, step, chunks, all: true });
    }
    this.#changed = true;
    return null;
  }

  #join(device: Device, { name, character }: MessageOf<'join'>): Refusal | null {
    const { members } = this.#party;
    const sameName = (other: Member) => other.name.toLowerCase() === name.toLowerCase();
    if (members.some(sameName)) return 'name-taken';
    const taken = new Set(members.map((member) => member.character));
    // Characters repeat only when there is no free one left.
    if (taken.has(character) && taken.size < CHARACTERS.length) return 'character-taken';

    const player = { seat: `s${this.#party.nextSeat++}`, name, character };
    const member: Member = {
      ...player,
      token: newToken(),
      code: this.#newCode(),
      points: 0,
      away: false,
    };
    members.push(member);
    this.#party.lead ??= member.seat;
    this.#sit(device, member);
    // Refused, and so left to watch, unless the game takes late joiners.
    if (this.#party.game) this.#play({ type: 'addPlayer', player });
    return null;
  }

  #claim(device: Device, { code }: MessageOf<'claim'>): Refusal | null {
    const member = this.#party.members.find((each) => each.code === code);
    if (!member) return 'unknown-code';
    // The old phone loses the seat, and the code cannot be used again.
    for (const other of this.#devices) if (other.seat === member.seat) other.seat = null;
    member.token = newToken();
    member.code = this.#newCode();
    this.#sit(device, member);
    return null;
  }

  #sit(device: Device, { seat, token }: Member): void {
    device.seat = seat;
    this.#hear(seat);
    device.connection.send({ type: 'welcome', seat, token });
    this.#changed = true;
  }

  #removePlayer(seat: string): Refusal | null {
    if (!this.#member(seat)) return 'unknown-seat';
    if (this.#party.game) this.#play({ type: 'removePlayer', seat });
    this.#party.members = this.#party.members.filter((member) => member.seat !== seat);
    this.#presence.delete(seat);
    for (const device of this.#devices) if (device.seat === seat) device.seat = null;
    if (this.#party.lead === seat) {
      this.#party.lead = this.#nextLead() ?? this.#party.members[0]?.seat ?? null;
    }
    this.#changed = true;
    return null;
  }

  /** What only the host may do. */
  #command(message: MessageOf<'resetScores' | 'newParty' | 'setWinter'>): null {
    if (message.type === 'newParty') return this.#newParty();
    if (message.type === 'resetScores') return this.#resetScores();
    this.#party.winter = message.on;
    this.#changed = true;
    return null;
  }

  #resetScores(): null {
    for (const member of this.#party.members) member.points = 0;
    this.#changed = true;
    return null;
  }

  #newParty(): null {
    // Numbers go on, so that nothing meant for an old game or seat fits a new one.
    const { gamesStarted, nextSeat, settings, memories, winter } = this.#party;
    this.#party = { ...emptyParty(), gamesStarted, nextSeat, settings, memories, winter };
    this.#presence.clear();
    for (const device of this.#devices) device.seat = null;
    this.#changed = true;
    return null;
  }

  // --- The game ---

  #startGame({ game: id, config }: MessageOf<'startGame'>): Refused {
    const { game, members } = this.#party;
    if (game && !game.session.result) return 'game-running';
    const definition = this.#options.games.get(id);
    if (!definition) return 'unknown-game';
    const { players, display } = definition.manifest;
    if (members.length < players.min || members.length > players.max) return 'player-count';
    const isDisplay = ({ role }: Device) => role === 'host' || role === 'display';
    if (display === 'required' && ![...this.#devices].some(isDisplay)) return 'needs-display';

    try {
      const settings = definition.config.safeParse(config);
      if (!settings.success) return 'invalid-config';
      const detail = definition.setupProblem?.(settings.data, members.length);
      if (detail) return { reason: 'setup-problem', detail };
      this.#changed = true;
      this.#party.notice = null;
      this.#party.game = null;
      this.#party.gamesStarted++;
      const session = start({
        game: definition,
        config,
        players: members.map(({ seat, name, character }) => ({ seat, name, character })),
        seed: randomInt(2 ** 32),
        now: this.#now,
        memory: this.#party.memories[id],
      });
      this.#setSession(session);
    } catch (error) {
      this.#fail(id, error);
      return 'game-failed';
    }
    this.#party.settings[id] = config;
    for (const { seat, away } of members) if (away) this.#play({ type: 'playerAway', seat });
    return null;
  }

  #play(input: Input): Refusal | null {
    const { game } = this.#party;
    if (!game) return 'no-game';
    const { session } = game;
    const { id } = session.game;
    // Moving the clock is not news, but a timer running out is.
    const elapsed = session.paused || session.result ? 0 : this.#now - session.now;
    if (session.timers.some(({ remainingMs }) => remainingMs <= elapsed)) this.#changed = true;
    try {
      const definition = this.#definition(id);
      const outcome = dispatch(definition, session, input, this.#now);
      this.#setSession(this.#endStream(definition, outcome.session));
      if (!outcome.rejected && input.type !== 'tick') this.#changed = true;
      return outcome.rejected;
    } catch (error) {
      this.#fail(id, error);
      return 'game-failed';
    }
  }

  /** Passes live input to every device at once, without touching the game or the snapshot. */
  #stream(
    sender: Device,
    seat: string,
    { step, data }: MessageOf<'stream'>,
    ref: number | null,
  ): Refusal | null {
    const { game, gamesStarted } = this.#party;
    if (!game) return 'no-game';
    const { session } = game;
    let checked;
    try {
      checked = checkChunk(this.#definition(session.game.id), session, { seat, step, data });
    } catch (error) {
      this.#fail(session.game.id, error);
      return 'game-failed';
    }
    if ('rejected' in checked) return checked.rejected;
    const live = this.#liveIn(gamesStarted, step);
    const bytes = live.bytes + JSON.stringify(checked.chunk).length;
    if (bytes > MAX_STREAM_BYTES) return 'stream-full';
    live.chunks.push(checked.chunk);
    this.#live = { ...live, bytes };
    const message = {
      type: 'stream',
      game: gamesStarted,
      step,
      chunks: [checked.chunk],
      all: false,
    } as const;
    for (const device of this.#devices) {
      if (device.role === null) continue;
      device.connection.send(device === sender && ref !== null ? { ...message, ref } : message);
    }
    return null;
  }

  #liveIn(game: number, step: string) {
    const live = this.#live;
    return live?.game === game && live.step === step ? live : { game, step, chunks: [], bytes: 0 };
  }

  /** Hands the rules what was streamed in a step that has just ended. */
  #endStream(definition: GameDefinition, session: Session): Session {
    const live = this.#live;
    if (!live || live.step === session.state.step) return session;
    this.#live = null;
    if (live.game !== this.#party.gamesStarted) return session;
    const { step, chunks } = live;
    return dispatch(definition, session, { type: 'stream', step, chunks }, this.#now).session;
  }

  /** Stores the game's new position, and pays out if it has just finished. */
  #setSession(session: Session): void {
    let awarded = null;
    const { game, members, memories } = this.#party;
    const { id } = session.game;
    const memory = memoryOf(this.#definition(id), session);
    if (session.result) {
      // A game that cannot show its ending has failed, and must not pay.
      for (const seat of [null, ...session.players.map((player) => player.seat)]) {
        frameFor(this.#definition(id), session, seat);
      }
      const alreadyPaid = game?.session.result ? game.awarded : null;
      awarded = alreadyPaid ?? pointsFor(session.result);
      if (!alreadyPaid) for (const member of members) member.points += awarded[member.seat] ?? 0;
    }
    this.#party.game = { session, awarded };
    // Kept from the start of a game, as it may never be finished.
    if (memory !== undefined) memories[id] = memory;
  }

  /** A game that throws is over, without points. Everyone returns to the lobby. */
  #fail(id: string, error: unknown): void {
    this.#options.logError(error, `The game "${id}" failed and was ended`);
    this.#party.game = null;
    this.#party.notice = { kind: 'game-failed', game: id };
    this.#changed = true;
  }

  #definition(id: string): GameDefinition {
    const definition = this.#options.games.get(id);
    if (!definition) throw new Error(`The game "${id}" is not installed`);
    return definition;
  }

  // --- Time and presence ---

  #catchUp(): void {
    const before = this.#now;
    this.#now = this.#options.now();
    const gap = this.#now - before;
    if (gap < 0 || gap > SLEPT_AFTER_MS) this.#wakeUp(gap);

    if (this.#party.game && !this.#party.game.session.result) this.#play({ type: 'tick' });

    for (const device of this.#devices) {
      if (this.#now - device.lastSeen < AWAY_AFTER_MS) continue;
      // Probably a sleeping phone. It connects again when it wakes.
      this.#devices.delete(device);
      device.connection.close();
    }
    for (const member of this.#party.members) {
      if (member.away || this.#silence(member.seat) < AWAY_AFTER_MS) continue;
      member.away = true;
      this.#changed = true;
      if (this.#party.game) this.#play({ type: 'playerAway', seat: member.seat });
    }
    const { lead } = this.#party;
    if (lead && this.#silence(lead) >= LEAD_LOST_AFTER_MS) {
      const next = this.#nextLead();
      if (next) {
        this.#party.lead = next;
        this.#changed = true;
      }
    }
  }

  /** The clock jumped, so silence means nothing. After a sleep the game comes back paused. */
  #wakeUp(jump: number): void {
    const slept = jump > 0;
    for (const device of this.#devices) device.lastSeen = this.#now;
    for (const presence of this.#presence.values()) {
      presence.lastSeen = this.#now;
      // Keeps the order in which people arrived.
      if (!slept) presence.since += jump;
    }
    const { game } = this.#party;
    if (!slept || !game || game.session.result) return;
    // Not a tick: that would run out every timer that came due in the gap.
    game.session = restore(this.#definition(game.session.game.id), game.session, this.#now);
    this.#changed = true;
  }

  /** Notes that a member is here, and tells the game if they were away. */
  #hear(seat: string): void {
    const presence = this.#presence.get(seat);
    if (presence) presence.lastSeen = this.#now;
    else this.#arrive(seat);
    const member = this.#member(seat);
    if (!member?.away) return;
    member.away = false;
    this.#arrive(seat);
    this.#changed = true;
    if (this.#party.game) this.#play({ type: 'playerBack', seat });
  }

  #arrive(seat: string): void {
    this.#presence.set(seat, { lastSeen: this.#now, since: this.#now });
  }

  #silence(seat: string): number {
    return this.#now - (this.#presence.get(seat)?.lastSeen ?? this.#now);
  }

  /** Whoever has been here longest without a break. Earlier joiners win ties. */
  #nextLead(): string | null {
    const since = (seat: string) => this.#presence.get(seat)?.since ?? this.#now;
    const here = this.#party.members.filter(({ away }) => !away);
    return here.sort((a, b) => since(a.seat) - since(b.seat))[0]?.seat ?? null;
  }

  #member(seat: string): Member | undefined {
    return this.#party.members.find((member) => member.seat === seat);
  }

  // --- Saving and sending ---

  /** If anything changed: saves, then sends every device its own complete view. */
  #publish(): void {
    while (this.#changed) {
      this.#changed = false;
      let views: [Device, StateMessage][];
      try {
        const known = [...this.#devices].filter(({ role }) => role !== null);
        views = known.map((device) => [device, this.#viewFor(device)]);
      } catch (error) {
        // Only a game's view() can throw here. Go round again without it.
        this.#fail(this.#party.game?.session.game.id ?? 'unknown', error);
        continue;
      }
      this.save();
      for (const [device, view] of views) device.connection.send(view);
    }
  }

  save(): void {
    try {
      this.#options.store.save(JSON.stringify(this.#party));
    } catch (error) {
      // Playing on without a snapshot beats stopping the evening.
      this.#options.logError(error, 'The party could not be saved');
    }
  }

  #load(): Party {
    const text = this.#options.store.load();
    if (text === null) return emptyParty();
    const party = parseJson(text) as Party | null;
    if (party?.format !== 1 || !Array.isArray(party.members)) {
      this.#options.logError(null, 'The saved party could not be read, so it was set aside');
      this.#options.store.setAside(text);
      return emptyParty();
    }
    // Saves from before there were settings, memories or a winter have none.
    party.memories ??= {};
    party.winter ??= false;
    party.settings = this.#usable(party.settings ?? {});
    if (!party.game) return party;
    const { id } = party.game.session.game;
    try {
      party.game.session = restore(this.#definition(id), party.game.session, this.#now);
    } catch (error) {
      this.#options.logError(error, `The saved game "${id}" was not resumed`);
      party.game = null;
      party.notice = { kind: 'game-not-resumed', game: id };
      this.#changed = true;
    }
    return party;
  }

  /** Drops settings that an updated game would refuse. Keeps those of games not installed now. */
  #usable(settings: Party['settings']): Party['settings'] {
    const fits = ([id, config]: [string, unknown]) => {
      try {
        return this.#options.games.get(id)?.config.safeParse(config).success ?? true;
      } catch {
        return false;
      }
    };
    return Object.fromEntries(Object.entries(settings).filter(fits));
  }

  /** The only place that decides what a device is told. */
  #viewFor(device: Device): StateMessage {
    const { role, seat } = device;
    const { members, lead, game, gamesStarted, notice, settings, winter } = this.#party;
    return {
      type: 'state',
      you: { role: role!, seat, lead: seat !== null && seat === lead },
      party: {
        players: members.map((member) => ({
          seat: member.seat,
          name: member.name,
          character: member.character,
          points: member.points,
          away: member.away,
          lead: member.seat === lead,
          ...(role === 'host' && { code: member.code }),
        })),
        characters: CHARACTERS,
        notice,
        phones: [...this.#devices].filter((device) => device.role === 'player').length,
        winter,
        ...(this.#mayControl(device) && { settings }),
      },
      game: game && { number: gamesStarted, ...this.#gameFor(game, seat) },
    };
  }

  #gameFor(
    { session, awarded }: NonNullable<Party['game']>,
    seat: string | null,
  ): Omit<NonNullable<StateMessage['game']>, 'number'> {
    const definition = this.#definition(session.game.id);
    return {
      id: session.game.id,
      theme: definition.manifest.theme,
      players: session.players,
      playing:
        session.players.some((player) => player.seat === seat) &&
        !session.removed.includes(seat ?? ''),
      frame: frameFor(definition, session, seat),
      awarded,
    };
  }

  #newCode(): string {
    // No I or O, which are easily misread.
    const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
    for (;;) {
      const code = Array.from({ length: 4 }, () => letters[randomInt(letters.length)]).join('');
      if (!this.#party.members.some((member) => member.code === code)) return code;
    }
  }
}

const newToken = () => randomBytes(16).toString('base64url');

function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}
