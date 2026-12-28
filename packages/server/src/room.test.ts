import { defineGame, z, type GameDefinition } from '@kingdom-party/sdk';
import {
  CHARACTERS,
  type ClientMessage,
  type ServerMessage,
  type StateMessage,
} from '@kingdom-party/sdk/protocol';
import { beforeEach, describe, expect, test } from 'vitest';
import { Room, type Device } from './room.ts';

interface ToyState {
  step: string;
  seats: string[];
  events: string[];
  secret: string;
}

/** Ends when anyone says "win"; crashes on request. */
function makeToy(overrides: Partial<GameDefinition['manifest']> = {}) {
  return defineGame({
    manifest: {
      id: 'toy',
      version: '1.0.0',
      sdk: '^0.1.0',
      players: { min: 2, max: 3 },
      display: 'optional',
      theme: 'tavern',
      summary: 'A toy.',
      minutes: 1,
      ...overrides,
    },
    config: z.object({ rounds: z.int().default(1) }),
    moves: { say: z.string() },
    // Only the first player may draw, and only while talking.
    stream: {
      data: z.string(),
      from: ({ step, seats }: ToyState) => (step === 'talk' ? seats.slice(0, 1) : []),
    },
    setup: (_ctx, _config, players): ToyState => ({
      step: 'talk',
      seats: players.map(({ seat }) => seat),
      events: [],
      secret: 'the butler',
    }),
    reduce(state, event): ToyState {
      if (event.type === 'timer') return { ...state, step: 'over' };
      if (event.type === 'move') {
        if (event.data === 'crash') throw new Error('the butler did it');
        return { ...state, step: event.data === 'win' ? 'over' : event.data };
      }
      if (event.type === 'command') {
        const { command } = event;
        const seats =
          command.name === 'addPlayer'
            ? [...state.seats, command.player.seat]
            : state.seats.filter((seat) => seat !== command.seat);
        return { ...state, seats, events: [...state.events, command.name] };
      }
      if (event.type === 'stream') {
        const line = event.chunks.map(({ seat, data }) => `${seat}${data}`).join();
        return { ...state, events: [...state.events, `${event.step}: ${line}`] };
      }
      return { ...state, events: [...state.events, `${event.type}:${event.seat}`] };
    },
    timers: () => [{ id: 'talk', durationMs: 120_000, adjustable: true }],
    view(state, viewer) {
      if (
        state.step === 'crash-view' ||
        (state.step === 'over' && state.events.includes('playerAway:s1'))
      )
        throw new Error('no view');
      return { events: state.events, viewer };
    },
    result: ({ step, seats }) =>
      step === 'over'
        ? { kind: 'ranked', ranks: seats.map((seat, i) => ({ seat, rank: i + 1 })) }
        : null,
  }) as unknown as GameDefinition;
}

class TestDevice {
  received: ServerMessage[] = [];
  closed = false;
  device: Device;
  private room: Room;
  private ref = 0;

  constructor(room: Room) {
    this.room = room;
    this.device = room.connect({
      send: (message) => this.received.push(message),
      close: () => (this.closed = true),
    });
  }
  /** Returns null if accepted, otherwise the reason it was refused. */
  send(message: ClientMessage): string | null {
    const ref = ++this.ref;
    this.room.receive(this.device, JSON.stringify({ ...message, ref }));
    const reply = this.received.findLast((m) => 'ref' in m && m.ref === ref);
    if (reply?.type === 'refused') return reply.reason;
    expect(reply?.type).toBe('ok');
    return null;
  }
  get state(): StateMessage {
    const state = this.received.findLast((m) => m.type === 'state');
    if (!state) throw new Error('No state received');
    return state;
  }
  get token(): string {
    const welcome = this.received.findLast((m) => m.type === 'welcome');
    if (!welcome) throw new Error('No welcome received');
    return welcome.token;
  }
  get seat(): string {
    return this.state.you.seat!;
  }
}

let now: number;
let saved: string | null;
let setAside: string[];
let logged: string[];
let room: Room;
let host: TestDevice;

function open(games = [makeToy()]) {
  return new Room({
    games: new Map(games.map((game) => [game.manifest.id, game])),
    library: {
      games: [],
      problems: [{ source: 'bad.kpgame', message: 'It is broken' }],
      joinUrl: null,
      build: 'test',
    },
    store: {
      load: () => saved,
      save: (text) => (saved = text),
      setAside: (text) => setAside.push(text),
    },
    now: () => now,
    logError: (error) => logged.push(String(error)),
  });
}
function device(message: ClientMessage) {
  const opened = new TestDevice(room);
  expect(opened.send(message)).toBeNull();
  return opened;
}
const characters = ['knight', 'mage', 'bard', 'rogue', 'monk'] as const;
let joined = 0;
function join(name = `P${joined}`) {
  const phone = device({ type: 'hello', role: 'player' });
  expect(
    phone.send({ type: 'join', name, character: characters[joined++ % characters.length]! }),
  ).toBeNull();
  return phone;
}
/** Lets time pass as the server would see it, with these devices still talking. */
function wait(ms: number, awake: TestDevice[] = []) {
  for (let left = ms; left > 0; left -= 1000) {
    now += Math.min(left, 1000);
    room.tick();
    for (const each of awake) each.send({ type: 'ping' });
  }
}
const player = (viewer: TestDevice, seat: string) =>
  viewer.state.party.players.find((each) => each.seat === seat);
const startGame: ClientMessage = { type: 'startGame', game: 'toy', config: {} };
const endGame = (): ClientMessage => ({ type: 'endGame', number: host.state.game!.number });
const say = (data: string, step = 'talk'): ClientMessage => ({
  type: 'move',
  step,
  move: 'say',
  data,
});

beforeEach(() => {
  now = 1_000_000;
  saved = null;
  setAside = [];
  logged = [];
  joined = 0;
  room = open();
  host = device({ type: 'hello', role: 'host' });
});

describe('joining', () => {
  test('gives a seat, and the first player leads', () => {
    const [a, b] = [join('Ann'), join('Bo')];
    expect(a.state.you).toEqual({ role: 'player', seat: a.seat, lead: true });
    expect(b.state.you.lead).toBe(false);
    expect(host.state.party.players).toMatchObject([
      { name: 'Ann', character: 'knight', points: 0, lead: true, away: false },
      { name: 'Bo', character: 'mage', lead: false },
    ]);
  });

  test('refuses a taken character or name, a blank name and a second seat', () => {
    const a = join('Ann');
    const b = device({ type: 'hello', role: 'player' });
    expect(b.send({ type: 'join', name: 'Bo', character: 'knight' })).toBe('character-taken');
    expect(b.send({ type: 'join', name: ' ann ', character: 'mage' })).toBe('name-taken');
    expect(b.send({ type: 'join', name: '   ', character: 'mage' })).toBe('invalid-message');
    expect(a.send({ type: 'join', name: 'Me', character: 'mage' })).toBe('not-allowed');
  });

  test('characters repeat once all are taken', () => {
    expect(host.state.party.characters).toEqual(CHARACTERS);
    for (const character of CHARACTERS) {
      const phone = device({ type: 'hello', role: 'player' });
      expect(phone.send({ type: 'join', name: character, character })).toBeNull();
    }
    const extra = device({ type: 'hello', role: 'player' });
    expect(extra.send({ type: 'join', name: 'Extra', character: 'knight' })).toBeNull();
  });
});

describe('capabilities', () => {
  const controls: ClientMessage[] = [
    startGame,
    { type: 'endGame', number: 1 },
    { type: 'pause' },
    { type: 'resume' },
    { type: 'skipTimer', step: 'talk', id: 'talk' },
    { type: 'extendTimer', step: 'talk', id: 'talk', ms: 1000 },
    { type: 'removePlayer', seat: 's1' },
    { type: 'passLead', seat: 's1' },
    { type: 'resetScores' },
    { type: 'newParty' },
    { type: 'setWinter', on: true },
  ];

  test.each(controls)('only the host or lead may send $type', (message) => {
    const [lead, other] = [join(), join()];
    const display = device({ type: 'hello', role: 'display' });
    const visitor = device({ type: 'hello', role: 'player' });
    const stranger = new TestDevice(room);
    const before = saved;
    for (const each of [other, display, visitor, stranger]) {
      expect(each.send(message)).toBe('not-allowed');
    }
    expect(saved).toBe(before);
    // Wiping the party or its scores belongs to the host alone, and so does the season.
    const hostOnly = ['newParty', 'resetScores', 'setWinter'].includes(message.type);
    if (hostOnly) expect(lead.send(message)).toBe('not-allowed');
    else expect(lead.send(message)).not.toBe('not-allowed');
    expect(host.send(message)).not.toBe('not-allowed');
  });

  test('displays and the host cannot make moves or join', () => {
    join();
    join();
    host.send(startGame);
    const display = device({ type: 'hello', role: 'display' });
    for (const each of [host, display]) {
      expect(each.send(say('hi'))).toBe('not-allowed');
      expect(each.send({ type: 'join', name: 'X', character: 'monk' })).toBe('not-allowed');
    }
  });

  test('a device cannot change its role', () => {
    const phone = join();
    expect(phone.send({ type: 'hello', role: 'host' })).toBe('not-allowed');
  });

  test('seat codes go to the host only, and tokens to nobody else', () => {
    const [a, b] = [join(), join()];
    const display = device({ type: 'hello', role: 'display' });
    const code = player(host, a.seat)?.code;
    expect(code).toMatch(/^[A-Z]{4}$/);
    for (const each of [a, b, display]) {
      expect(JSON.stringify(each.state)).not.toContain('"code"');
      expect(JSON.stringify(each.state)).not.toContain('token');
    }
    for (const each of [host, b, display]) {
      expect(JSON.stringify(each.received)).not.toContain(a.token);
    }
  });

  test('only the host is told what is wrong with a game', () => {
    const display = device({ type: 'hello', role: 'display' });
    const problems = ({ received }: TestDevice) =>
      received.flatMap((message) => (message.type === 'library' ? message.problems : []));
    expect(problems(host)).toHaveLength(1);
    expect(problems(join())).toEqual([]);
    expect(problems(display)).toEqual([]);
  });

  test('the number of connected phones is known, seated or not', () => {
    join();
    const visitor = device({ type: 'hello', role: 'player' });
    expect(host.state.party.phones).toBe(2);
    room.disconnect(visitor.device);
    room.tick();
    expect(host.state.party.phones).toBe(1);
  });

  test('raw game state reaches no device', () => {
    const phones = [join(), join()];
    host.send(startGame);
    for (const each of [host, ...phones]) {
      expect(each.state.game).not.toBeNull();
      expect(JSON.stringify(each.received)).not.toContain('butler');
    }
  });
});

test.each(['nonsense', '[]', '{"type":"dance"}', '{"type":"hello","role":"king"}'])(
  'a malformed message is refused: %s',
  (raw) => {
    const visitor = new TestDevice(room);
    room.receive(visitor.device, raw);
    expect(visitor.received).toEqual([{ type: 'refused', ref: null, reason: 'invalid-message' }]);
  },
);

describe('coming and going', () => {
  test('a token returns the player to their seat', () => {
    const a = join();
    const { seat, token } = a;
    room.disconnect(a.device);
    const again = device({ type: 'hello', role: 'player', token });
    expect(again.seat).toBe(seat);
  });

  test('a player is away after 15 seconds of silence, and back when heard', () => {
    const [a, b] = [join(), join()];
    host.send(startGame);
    wait(14_000, [a, host]);
    expect(player(host, b.seat)?.away).toBe(false);
    wait(1000, [a, host]);
    expect(player(host, b.seat)?.away).toBe(true);
    expect(b.closed).toBe(true);
    const again = device({ type: 'hello', role: 'player', token: b.token });
    expect(player(host, b.seat)?.away).toBe(false);
    expect(again.state.game?.frame.view).toMatchObject({
      events: [`playerAway:${b.seat}`, `playerBack:${b.seat}`],
    });
  });

  test('the lead passes on after 60 seconds, to the longest-connected player', () => {
    const [a, b, c] = [join(), join(), join()];
    // b drops and returns, so c has been connected longer.
    wait(16_000, [a, c, host]);
    const back = device({ type: 'hello', role: 'player', token: b.token });
    wait(59_000, [back, c, host]);
    expect(player(host, a.seat)?.lead).toBe(true);
    wait(1000, [back, c, host]);
    expect(player(host, c.seat)?.lead).toBe(true);
  });

  test('the lead stays put while nobody else is there', () => {
    const a = join();
    wait(90_000, [host]);
    expect(player(host, a.seat)?.lead).toBe(true);
  });

  test('the lead can be handed over', () => {
    const [a, b] = [join(), join()];
    expect(a.send({ type: 'passLead', seat: b.seat })).toBeNull();
    expect(b.state.you.lead).toBe(true);
    expect(a.send({ type: 'pause' })).toBe('not-allowed');
    expect(b.send({ type: 'passLead', seat: 'nobody' })).toBe('unknown-seat');
  });

  test('a seat code moves a player to a new phone, once', () => {
    const a = join();
    const { seat, token } = a;
    const code = player(host, seat)!.code!;
    const phone = device({ type: 'hello', role: 'player' });
    expect(phone.send({ type: 'claim', code: 'ZZZZZ' })).toBe('invalid-message');
    expect(phone.send({ type: 'claim', code: code.toLowerCase() })).toBeNull();
    expect(phone.seat).toBe(seat);
    expect(a.state.you.seat).toBeNull();
    expect(device({ type: 'hello', role: 'player', token }).state.you.seat).toBeNull();
    const thief = device({ type: 'hello', role: 'player' });
    expect(thief.send({ type: 'claim', code })).toBe('unknown-code');
  });

  test('a removed player loses their seat and the lead moves on', () => {
    const [a, b, c] = [join(), join(), join()];
    host.send(startGame);
    const { seat } = a;
    expect(host.send({ type: 'removePlayer', seat })).toBeNull();
    expect(a.state.you).toEqual({ role: 'player', seat: null, lead: false });
    expect(b.state.you.lead).toBe(true);
    expect(c.state.game?.frame.view).toMatchObject({ events: ['removePlayer'] });
    // Their name stays available to the game that is running.
    expect(c.state.game?.players.map((each) => each.seat)).toContain(seat);
  });
});

describe('playing', () => {
  test('points are awarded once, when the game ends, and add up', () => {
    const [a, b] = [join(), join()];
    for (const total of [5, 10]) {
      expect(host.send(startGame)).toBeNull();
      expect(a.send(say('win'))).toBeNull();
      wait(3000, [a, b, host]);
      expect(host.state.game?.awarded).toEqual({ [a.seat]: 5, [b.seat]: 3 });
      expect(player(host, a.seat)?.points).toBe(total);
    }
    expect(host.send(endGame())).toBeNull();
    expect(host.state.game).toBeNull();
    expect(player(host, a.seat)?.points).toBe(10);
  });

  test('a game that cannot show its ending awards nothing', () => {
    const [a, b] = [join(), join()];
    wait(15_000, [b, host]);
    host.send(startGame);
    expect(b.send(say('win'))).toBe('game-failed');
    expect(host.state.party.notice?.kind).toBe('game-failed');
    expect(host.state.party.players.map(({ points }) => points)).toEqual([0, 0]);
    expect(a.closed).toBe(true);
  });

  test('leaving a finished game cannot end the next one', () => {
    const [a] = [join(), join()];
    host.send(startGame);
    a.send(say('win'));
    const late = endGame();
    host.send(startGame);
    expect(a.send(late)).toBe('wrong-game');
    expect(host.state.game?.frame.result).toBeNull();
  });

  test('a game that is over at once still pays, even straight after another', () => {
    const instant = makeToy();
    instant.manifest = { ...instant.manifest, id: 'instant' };
    const { setup } = instant;
    instant.setup = (...args) => ({ ...(setup(...args) as ToyState), step: 'over' });
    room = open([instant]);
    host = device({ type: 'hello', role: 'host' });
    const [a] = [join(), join()];
    for (const total of [5, 10]) {
      host.send({ ...startGame, game: 'instant' });
      expect(player(host, a.seat)?.points).toBe(total);
    }
  });

  test('an abandoned game awards nothing', () => {
    const [a] = [join(), join()];
    host.send(startGame);
    host.send(endGame());
    expect(host.state.game).toBeNull();
    expect(player(host, a.seat)?.points).toBe(0);
  });

  test('a start is refused when it cannot work', () => {
    join();
    expect(host.send(startGame)).toBe('player-count');
    join();
    expect(host.send({ ...startGame, game: 'chess' })).toBe('unknown-game');
    expect(host.send({ ...startGame, config: { rounds: 'x' } })).toBe('invalid-config');
    expect(host.send(startGame)).toBeNull();
    expect(host.send(startGame)).toBe('game-running');
  });

  test('a game says why its settings do not suit this many players', () => {
    const crowd = {
      ...makeToy(),
      setupProblem: ({ rounds }: { rounds: number }, players: number) =>
        rounds > players ? `${players} players can play ${players} rounds at most.` : null,
    } as GameDefinition;
    room = open([crowd]);
    host = device({ type: 'hello', role: 'host' });
    join();
    join();
    expect(host.send({ ...startGame, config: { rounds: 3 } })).toBe('setup-problem');
    expect(host.received.at(-1)).toMatchObject({ detail: '2 players can play 2 rounds at most.' });
    expect(host.state).toMatchObject({ game: null, party: { settings: {}, notice: null } });
    expect(host.send({ ...startGame, config: { rounds: 2 } })).toBeNull();
  });

  test('a game that needs a display waits for one', () => {
    saved = null;
    room = open([makeToy({ display: 'required' })]);
    const [lead] = [join(), join()];
    expect(lead.send(startGame)).toBe('needs-display');
    const display = device({ type: 'hello', role: 'display' });
    expect(lead.send(startGame)).toBeNull();
    expect(display.state.game).not.toBeNull();
  });

  test('a late joiner watches by default', () => {
    join();
    join();
    host.send(startGame);
    const late = join();
    expect(late.state.game?.playing).toBe(false);
    expect(late.state.game?.frame.view).toMatchObject({ viewer: { kind: 'public' } });
    expect(late.send(say('hi'))).toBe('unknown-seat');
  });

  test('a late joiner plays if the game allows it', () => {
    room = open([makeToy({ lateJoin: 'allow' })]);
    host = device({ type: 'hello', role: 'host' });
    join();
    join();
    host.send(startGame);
    expect(join().state.game?.playing).toBe(true);
    // The game is full now, so the next one watches.
    expect(join().state.game?.playing).toBe(false);
  });

  test('someone away at the start is reported to the game', () => {
    const [a, b] = [join(), join()];
    wait(15_000, [a, host]);
    host.send(startGame);
    expect(a.state.game?.frame.view).toMatchObject({ events: [`playerAway:${b.seat}`] });
  });

  test('timers can be paused, extended and skipped', () => {
    const [a, b] = [join(), join()];
    host.send(startGame);
    host.send({ type: 'pause' });
    wait(200_000, [a, b, host]);
    expect(host.state.game?.frame).toMatchObject({ paused: true, step: 'talk' });
    host.send({ type: 'resume' });
    expect(a.send({ type: 'extendTimer', step: 'talk', id: 'talk', ms: 60_000 })).toBeNull();
    expect(host.state.game?.frame.timers[0]?.remainingMs).toBe(180_000);
    expect(a.send({ type: 'skipTimer', step: 'talk', id: 'talk' })).toBeNull();
    expect(host.state.game?.frame.result).not.toBeNull();
  });

  test.each(['crash', 'crash-view'])('a game that fails (%s) ends without points', (word) => {
    const [a] = [join(), join()];
    host.send(startGame);
    a.send(say(word));
    expect(host.state.game).toBeNull();
    expect(host.state.party.notice).toEqual({ kind: 'game-failed', game: 'toy' });
    expect(player(host, a.seat)?.points).toBe(0);
    expect(logged).toHaveLength(1);
    expect(JSON.stringify([host.received, a.received])).not.toContain('butler');
    expect(host.send(startGame)).toBeNull();
    expect(host.state.party.notice).toBeNull();
  });
});

describe('live input', () => {
  const draw = (data: unknown, step = 'talk'): ClientMessage => ({ type: 'stream', step, data });
  const streamed = (viewer: TestDevice) =>
    viewer.received
      .filter((message) => message.type === 'stream')
      .flatMap(({ all, chunks }) => (all ? [] : chunks.map(({ data }) => data)));
  let ann: TestDevice;
  let bo: TestDevice;
  beforeEach(() => {
    [ann, bo] = [join(), join()];
    host.send(startGame);
  });

  test('reaches every device at once, and only the sender gets its number back', () => {
    const screen = device({ type: 'hello', role: 'display' });
    expect(ann.send(draw('/'))).toBeNull();
    expect(ann.send(draw('|'))).toBeNull();
    for (const each of [host, screen, ann, bo]) expect(streamed(each)).toEqual(['/', '|']);
    const refs = (viewer: TestDevice) =>
      viewer.received.flatMap((m) => (m.type === 'stream' && m.ref !== undefined ? [m.ref] : []));
    expect(refs(ann)).toHaveLength(2);
    expect(refs(bo)).toEqual([]);
  });

  test('is not saved, and does not send anyone a new view', () => {
    const before = saved;
    const views = host.received.filter(({ type }) => type === 'state').length;
    ann.send(draw('/'));
    room.tick();
    expect(saved).toBe(before);
    expect(host.received.filter(({ type }) => type === 'state')).toHaveLength(views);
  });

  test('goes to the rules once, when the step ends', () => {
    ann.send(draw('/'));
    ann.send(draw('|'));
    bo.send(say('look'));
    expect(host.state.game?.frame.view).toMatchObject({ events: ['talk: s1/,s1|'] });
    expect(saved).toContain('talk: s1/,s1|');
    bo.send(say('again', 'look'));
    expect(host.state.game?.frame.view).toMatchObject({ events: ['talk: s1/,s1|'] });
  });

  test('is refused from the wrong person, at the wrong time or in the wrong form', () => {
    expect(bo.send(draw('/'))).toBe('not-allowed');
    expect(host.send(draw('/'))).toBe('not-allowed');
    expect(ann.send(draw('/', 'earlier'))).toBe('wrong-step');
    expect(ann.send(draw(7))).toBe('invalid-move');
    host.send({ type: 'pause' });
    expect(ann.send(draw('/'))).toBe('paused');
    host.send(endGame());
    expect(ann.send(draw('/'))).toBe('no-game');
    expect(streamed(host)).toEqual([]);
  });

  test('has a limit in each step', () => {
    const large = 'x'.repeat(60_000);
    for (let i = 0; i < 4; i++) expect(ann.send(draw(large))).toBeNull();
    expect(ann.send(draw(large))).toBe('stream-full');
    expect(ann.send(draw('/'))).toBeNull();
    expect(streamed(bo)).toHaveLength(5);
  });

  test('a device that comes back gets all of it, but nothing from an earlier game', () => {
    ann.send(draw('/'));
    ann.send(draw('|'));
    const latest = () => {
      const back = device({ type: 'hello', role: 'player', token: bo.token });
      return back.received.find((message) => message.type === 'stream');
    };
    expect(latest()).toMatchObject({
      all: true,
      step: 'talk',
      chunks: [
        { seat: 's1', data: '/' },
        { seat: 's1', data: '|' },
      ],
    });
    host.send(endGame());
    host.send(startGame);
    expect(latest()).toMatchObject({ all: true, chunks: [] });
    bo.send(say('look'));
    expect(host.state.game?.frame.view).toMatchObject({ events: [] });
  });

  test('a restart in the middle loses only what was live', () => {
    ann.send(draw('/'));
    room = open();
    host = device({ type: 'hello', role: 'host' });
    expect(host.received.find(({ type }) => type === 'stream')).toMatchObject({ chunks: [] });
    host.send({ type: 'resume' });
    const back = device({ type: 'hello', role: 'player', token: ann.token });
    expect(back.send(draw('|'))).toBeNull();
    back.send(say('look'));
    expect(host.state.game?.frame.view).toMatchObject({ events: ['talk: s1|'] });
  });
});

describe('restarting', () => {
  test.each(['{', '{"format":2}', '{"format":1}'])(
    'sets aside a saved party it cannot read: %s',
    (text) => {
      saved = text;
      room = open();
      expect(setAside).toEqual([text]);
      expect(logged).toHaveLength(1);
      expect(device({ type: 'hello', role: 'host' }).state.party.players).toEqual([]);
    },
  );

  test('resumes the same step, paused, with the party, points and time left', () => {
    const [a, b] = [join(), join()];
    host.send(startGame);
    a.send(say('win'));
    host.send(startGame);
    wait(5000, [a, b, host]);
    a.send(say('second-step'));
    const before = saved;

    now += 3_600_000;
    room = open();
    expect(saved).toBe(before);
    const again = device({ type: 'hello', role: 'player', token: a.token });
    expect(again.seat).toBe(a.seat);
    expect(again.state.game?.frame).toMatchObject({ step: 'second-step', paused: true });
    expect(again.state.game?.frame.timers[0]?.remainingMs).toBe(115_000);
    expect(player(again, a.seat)).toMatchObject({ points: 5, lead: true, away: false });
    expect(again.send({ type: 'resume' })).toBeNull();
    expect(again.state.game?.frame.paused).toBe(false);
  });

  test.each([
    ['changed version', () => [makeToy({ version: '1.0.1' })]],
    ['is gone', () => []],
  ])('keeps the party but not the game if the game %s', (_name, games) => {
    const [a] = [join(), join()];
    host.send(startGame);
    room = open(games());
    const again = device({ type: 'hello', role: 'player', token: a.token });
    expect(again.seat).toBe(a.seat);
    expect(again.state.game).toBeNull();
    expect(again.state.party.notice).toEqual({ kind: 'game-not-resumed', game: 'toy' });
  });

  test('game numbers do not repeat after a new party', () => {
    const play = () => {
      join();
      join();
      host.send(startGame);
      return host.state.game!.number;
    };
    const first = play();
    host.send({ type: 'newParty' });
    expect(play()).not.toBe(first);
  });

  test('a new party clears everyone, even after a restart', () => {
    const a = join();
    join();
    host.send(startGame);
    expect(host.send({ type: 'newParty' })).toBeNull();
    expect(host.state).toMatchObject({ game: null, party: { players: [] } });
    expect(a.state.you.seat).toBeNull();
    room = open();
    expect(device({ type: 'hello', role: 'player', token: a.token }).state.you.seat).toBeNull();
  });
});

describe('party commands', () => {
  test('resetting scores keeps the players, the lead and the game', () => {
    const [a, b] = [join(), join()];
    host.send(startGame);
    a.send(say('win'));
    host.send(startGame);
    expect(player(host, a.seat)?.points).toBe(5);
    expect(host.send({ type: 'resetScores' })).toBeNull();
    expect(host.state.party.players.map(({ points }) => points)).toEqual([0, 0]);
    expect(host.state.game?.frame.step).toBe('talk');
    expect(a.state.you).toMatchObject({ seat: a.seat, lead: true });
    b.send(say('win'));
    expect(player(host, a.seat)?.points).toBe(5);
  });

  test('scores reset on the results page are not paid out again', () => {
    const [a] = [join(), join()];
    host.send(startGame);
    a.send(say('win'));
    host.send({ type: 'resetScores' });
    room.tick();
    host.send(endGame());
    expect(player(host, a.seat)?.points).toBe(0);
  });

  test.each(['resetScores', 'newParty'] as const)(
    'the settings each game was last started with survive %s and a restart',
    (type) => {
      join();
      join();
      expect(host.state.party.settings).toEqual({});
      host.send({ ...startGame, config: { rounds: 4 } });
      host.send({ type });
      expect(host.state.party.settings).toEqual({ toy: { rounds: 4 } });
      room = open();
      const again = device({ type: 'hello', role: 'host' });
      expect(again.state.party.settings).toEqual({ toy: { rounds: 4 } });
    },
  );

  test('winter reaches every device, and outlasts a new party and a restart', () => {
    const phone = join();
    const display = device({ type: 'hello', role: 'display' });
    expect(display.state.party.winter).toBe(false);
    expect(host.send({ type: 'setWinter', on: true })).toBeNull();
    for (const each of [host, phone, display]) expect(each.state.party.winter).toBe(true);
    host.send({ type: 'newParty' });
    room = open();
    host = device({ type: 'hello', role: 'host' });
    expect(host.state.party.winter).toBe(true);
    host.send({ type: 'setWinter', on: false });
    expect(host.state.party.winter).toBe(false);
  });

  test('a save from before there was a winter has none', () => {
    join();
    const party = JSON.parse(saved!) as { winter?: unknown };
    delete party.winter;
    saved = JSON.stringify(party);
    room = open();
    const { players, winter } = device({ type: 'hello', role: 'host' }).state.party;
    expect({ winter, players: players.length }).toEqual({ winter: false, players: 1 });
    expect(setAside).toEqual([]);
  });

  test('refused settings are not remembered', () => {
    join();
    join();
    expect(host.send({ ...startGame, config: { rounds: 'many' } })).toBe('invalid-config');
    expect(host.state.party.settings).toEqual({});
  });

  test('settings go only to those who can start a game', () => {
    const [lead, other] = [join(), join()];
    const display = device({ type: 'hello', role: 'display' });
    host.send({ ...startGame, config: { rounds: 4 } });
    expect(lead.state.party.settings).toEqual({ toy: { rounds: 4 } });
    for (const each of [other, display]) expect(each.state.party).not.toHaveProperty('settings');
  });

  test('settings that no longer fit the game are dropped, and an older save has none', () => {
    join();
    join();
    host.send({ ...startGame, config: { rounds: 4 } });
    host.send(endGame());
    const party = JSON.parse(saved!) as { settings?: unknown };
    saved = JSON.stringify({ ...party, settings: { toy: { rounds: 'many' }, gone: { a: 1 } } });
    room = open();
    const settings = () => device({ type: 'hello', role: 'host' }).state.party.settings;
    expect(settings()).toEqual({ gone: { a: 1 } });
    delete party.settings;
    saved = JSON.stringify(party);
    room = open();
    expect(settings()).toEqual({});
    expect(setAside).toEqual([]);
  });
});

test('if the host computer sleeps, the game comes back paused and nobody is away', () => {
  const [a, b] = [join(), join()];
  host.send(startGame);
  wait(5000, [a, b, host]);
  now += 8 * 3_600_000;
  room.tick();
  expect(host.state.game?.frame).toMatchObject({ step: 'talk', paused: true });
  expect(host.state.game?.frame.timers[0]?.remainingMs).toBe(115_000);
  expect(player(host, b.seat)?.away).toBe(false);
  expect(player(host, a.seat)?.lead).toBe(true);
});

test('a clock set back does not change who has been connected longest', () => {
  const [a, b] = [join(), join()];
  now -= 3_600_000;
  room.tick();
  const c = join();
  wait(60_000, [b, c, host]);
  expect(player(host, a.seat)?.away).toBe(true);
  expect(player(host, b.seat)?.lead).toBe(true);
});

describe('what a game remembers', () => {
  const Memory = z.array(z.string()).catch([]);
  /** Remembers what was said in it, and shows what it remembered from before. */
  const diary = () => {
    const toy = makeToy() as GameDefinition;
    return {
      ...toy,
      setup: (ctx, config, players, memory) => ({
        ...(toy.setup(ctx, config, players) as ToyState),
        events: Memory.parse(memory),
      }),
      remember: ({ step, events }: ToyState) => [...events, step],
    } as GameDefinition;
  };
  const events = () => (host.state.game?.frame.view as { events: string[] }).events;

  test('outlasts an abandoned game, a new party and a restart, and is sent to nobody', () => {
    room = open([diary()]);
    host = device({ type: 'hello', role: 'host' });
    const [lead] = [join(), join()];
    host.send(startGame);
    expect(events()).toEqual([]);
    lead.send(say('a-secret-word'));
    host.send(endGame());
    host.send({ type: 'newParty' });
    expect(JSON.stringify(host.received)).not.toContain('memories');
    room = open([diary()]);
    host = device({ type: 'hello', role: 'host' });
    join();
    join();
    expect(JSON.stringify(host.received)).not.toContain('a-secret-word');
    host.send(startGame);
    expect(events()).toEqual(['a-secret-word']);
  });

  test('an older save has none, and a game without it leaves none', () => {
    join();
    join();
    host.send(startGame);
    const party = JSON.parse(saved!) as { memories?: unknown };
    expect(party.memories).toEqual({});
    delete party.memories;
    saved = JSON.stringify(party);
    room = open([diary()]);
    host = device({ type: 'hello', role: 'host' });
    host.send(endGame());
    expect(host.send(startGame)).toBeNull();
    expect(setAside).toEqual([]);
  });
});
