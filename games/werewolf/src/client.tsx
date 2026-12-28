import { defineClient, useGame } from '@kingdom-party/sdk/client';
import {
  ChooseOption,
  ChoosePlayer,
  Countdown,
  Lineup,
  Narration,
  PlayerName,
  PrivateCard,
  Prompt,
  Reveal,
  Scene as Place,
  Sprite,
  Vote,
  type Pose,
} from '@kingdom-party/ui';
import { useEffect, useState, type ReactNode } from 'react';
import type game from './index.ts';
import type { Turn, View } from './index.ts';
import { POWERS, ROLE_NAMES } from './words.ts';

const useWerewolf = () => useGame<typeof game>();

/** Turns a seat into a name for use inside a sentence. */
function useNames() {
  const { players } = useWerewolf();
  return (seat: string | null) => players.find((each) => each.seat === seat)?.name ?? 'someone';
}

const plain = { listStyle: 'none', margin: 0, padding: 0 } as const;
const row = {
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: '0.25rem 0.75rem',
  margin: '0.5rem 0',
} as const;

/** Night or day in the village, as the phase has it. */
function Surroundings() {
  const { phase, winner } = useWerewolf().view;
  const night =
    phase === 'over' ? winner !== 'village' : ['roles', 'choices', 'responses'].includes(phase);
  return <Place name={night ? 'night-village' : 'day-village'} />;
}

function Player() {
  const { view, viewer, step } = useWerewolf();
  return (
    <>
      <Surroundings />
      <Story />
      {viewer.kind === 'out' && view.phase !== 'over' && (
        <Prompt title="You are out">
          <p>You can see everything now. Keep it to yourself.</p>
        </Prompt>
      )}
      {view.turn ? <MyTurn key={step} turn={view.turn} /> : <Scene />}
      {viewer.kind === 'player' && view.phase !== 'over' && <MyRole />}
      {viewer.kind === 'out' && view.phase !== 'over' && (
        <>
          <Village title="Who everyone is" />
          <Recap />
        </>
      )}
    </>
  );
}

function Display() {
  return (
    <>
      <Surroundings />
      <Story />
      <Scene />
    </>
  );
}

/** The storyteller's line. The lead gets two other ideas when reading aloud. */
function Story() {
  const { view, lead } = useWerewolf();
  const { mode, text, ideas } = view.narration;
  if (mode !== 'lead' || !lead) return <Narration>{text}</Narration>;
  return (
    <section aria-label="Read aloud">
      <p>
        <strong>Read this aloud:</strong>
      </p>
      <Narration>{text}</Narration>
      <details>
        <summary>Two other ideas</summary>
        {ideas.map((idea) => (
          <Narration key={idea}>{idea}</Narration>
        ))}
      </details>
    </section>
  );
}

/** What anybody may see of this phase. */
function Scene() {
  const { view } = useWerewolf();
  const nameOf = useNames();
  const { phase, day, progress } = view;
  switch (phase) {
    case 'roles':
      return (
        <>
          <Prompt title="Everyone has a secret role">
            <p>Look at yours on your phone, and let nobody else see it.</p>
            <p>
              Some night questions are decoys. Their answers change nothing, and only hide who has a
              special role.
            </p>
          </Prompt>
          <Countdown />
          <RoleList />
        </>
      );
    case 'choices':
    case 'responses':
      return (
        <>
          <Prompt title={`Night ${day}`}>
            <p>Everyone in the village is choosing on their phone.</p>
            {view.quietNight && <p>The werewolves take nobody tonight.</p>}
          </Prompt>
          <Countdown />
          <Progress {...progress} />
          <Village />
        </>
      );
    case 'dawn':
      return (
        <>
          <News title={`Dawn of day ${day}`} />
          <Village />
        </>
      );
    case 'shot':
      return (
        <>
          <Prompt title={`${nameOf(view.shooter)} is a Hunter`}>
            <p>They may take one player with them.</p>
          </Prompt>
          <Countdown />
          <News title="Out of the village" />
        </>
      );
    case 'discussion':
      return (
        <>
          <Prompt title={`Day ${day}: who is a werewolf?`}>
            <p>Talk it over. The vote comes next.</p>
          </Prompt>
          <Countdown />
          <News title="Last night" />
          <Village />
          <RoleList />
        </>
      );
    case 'vote':
      return (
        <>
          <Prompt title="Who should leave the village?">
            <p>Votes stay secret until everyone has voted or time runs out.</p>
          </Prompt>
          <Countdown />
          <Progress {...progress} />
          <Village />
        </>
      );
    case 'verdict':
      return (
        <>
          <News title="The village has voted" />
          <Votes />
        </>
      );
    case 'over':
      return (
        <>
          <Reveal title={view.winner === 'village' ? 'The village wins!' : 'The werewolves win!'}>
            <Werewolf pose={view.winner === 'village' ? 'out' : 'cheer'} />
          </Reveal>
          <Village title="Who everyone was" />
          <Recap />
        </>
      );
  }
}

function Progress({ answered, total }: { answered?: number; total?: number }) {
  return (
    <p>
      {answered} of {total} have answered
    </p>
  );
}

// --- Taking a turn ---

function MyTurn({ turn }: { turn: Turn }) {
  const { view, send } = useWerewolf();
  const { answer } = turn;
  if (view.phase === 'vote') {
    return (
      <>
        <Prompt title="Who should leave the village?" />
        <Countdown />
        <Vote
          seats={turn.choices.filter((seat) => !turn.cannot.includes(seat))}
          chosen={answer?.seat ?? null}
          onVote={(seat) => void send('vote', seat)}
          allowSkip
          skipLabel="Nobody"
          skipped={answer !== null && answer.seat === null}
          progress={{ voted: view.progress?.answered ?? 0, total: view.progress?.total ?? 0 }}
        />
      </>
    );
  }
  if (view.phase === 'shot') {
    return (
      <>
        <Prompt title="You may take one player with you">
          <p>Your first tap counts.</p>
        </Prompt>
        <Countdown />
        <Vote
          seats={turn.choices}
          onVote={(seat) => void send('shoot', seat)}
          allowSkip
          skipLabel="Hold fire"
        />
      </>
    );
  }
  return <NightTurn turn={turn} />;
}

/**
 * False for the first moment of a step. Both night steps have the same buttons in the
 * same places, so a tap meant for the first could otherwise poison someone in the second.
 */
function useSettled(): boolean {
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    const timeout = setTimeout(() => setSettled(true), 800);
    return () => clearTimeout(timeout);
  }, []);
  return settled;
}

/**
 * Night screens look alike for every role: the same heading, names and buttons, and
 * two lines of small text. Somebody glancing over learns nothing. So a name that may
 * not be picked is not grayed out; tapping it says why.
 */
function NightTurn({ turn }: { turn: Turn }) {
  const { view, send, me } = useWerewolf();
  const [refused, setRefused] = useState<string | null>(null);
  const [unsure, setUnsure] = useState(false);
  const settled = useSettled();
  const { about, question } = useNightText(turn);
  const first = view.phase === 'choices';
  const { answer, canHeal } = turn;

  const pick = (seat: string) => {
    if (turn.cannot.includes(seat)) return setRefused(whyNot(turn, seat === me?.seat));
    setRefused(null);
    void (first ? send('choose', seat) : send('respond', { seat }));
  };
  const other = (value: 'left' | 'right') => {
    setRefused(null);
    setUnsure(value === 'left');
    void send('respond', value === 'left' && canHeal ? 'heal' : 'pass');
  };
  const passed = answer?.task === 'pass' ? (unsure && !canHeal ? 'left' : 'right') : null;
  return (
    <>
      <Prompt title={first ? 'Choose a player' : 'One more question'}>
        {/* Room for the longest text, or the buttons would sit lower for some roles. */}
        <p style={{ minHeight: '4.2em' }}>{about}</p>
        <p style={{ minHeight: '2.8em' }} role="status">
          {refused ?? question}
        </p>
      </Prompt>
      <Countdown />
      <ChoosePlayer
        seats={turn.choices}
        chosen={answer?.task === 'heal' ? null : (answer?.seat ?? null)}
        onChoose={pick}
        disabled={!settled}
      />
      {!first && (
        <ChooseOption
          label="Other answers"
          options={[
            { value: 'left', label: canHeal ? 'Heal' : 'Unsure' },
            { value: 'right', label: 'Nobody' },
          ]}
          chosen={answer?.task === 'heal' ? 'left' : passed}
          onChoose={other}
          disabled={!settled}
        />
      )}
      <Progress {...view.progress} />
    </>
  );
}

function whyNot({ task }: Turn, isMe: boolean): string {
  if (task === 'kill') return 'Werewolves cannot attack each other.';
  if (task === 'protect') return 'You protected them last night. Pick someone else.';
  return isMe ? 'You cannot pick yourself.' : 'You cannot pick them.';
}

function useNightText(turn: Turn): { about: string; question: string } {
  const { view, me } = useWerewolf();
  const nameOf = useNames();
  const { task, victim } = turn;
  if (view.phase === 'choices') {
    const others = view.pack.filter(({ seat }) => seat !== me?.seat);
    const pack = others.map(({ seat, choice }) =>
      choice ? `${nameOf(seat)} picks ${nameOf(choice)}.` : `${nameOf(seat)} is still choosing.`,
    );
    const questions: Partial<Record<Turn['task'], string>> = {
      kill: 'Whom do the werewolves take tonight?',
      see: 'Whose secret do you want to know?',
      protect: 'Whom do you protect tonight?',
    };
    return {
      about: pack.join(' ') || 'You can change your mind until time runs out.',
      question: questions[task] ?? 'Whom do you suspect of being a werewolf?',
    };
  }
  const finding = view.findings.find(({ night }) => night === view.day);
  if (finding) {
    const { seat, wolf } = finding;
    return {
      about: `${nameOf(seat)} is ${wolf ? 'a werewolf' : 'not a werewolf'}.`,
      question: 'Whom do you trust the most?',
    };
  }
  if (view.me?.role === 'witch') {
    const attacked = victim === me?.seat ? 'you' : nameOf(victim);
    return {
      about: victim
        ? `The werewolves came for ${attacked}.${turn.canHeal ? ' You can heal.' : ''}`
        : 'The werewolves came for nobody.',
      question:
        task === 'poison'
          ? 'Tap a name to poison them, or tap Nobody.'
          : 'You cannot use poison tonight. Whom do you trust the most?',
    };
  }
  return { about: 'The night is nearly over.', question: 'Whom do you trust the most?' };
}

// --- What a player knows ---

function MyRole() {
  const { view, me } = useWerewolf();
  const nameOf = useNames();
  if (!view.me) return null;
  const { role } = view.me;
  const pack = view.players.filter((each) => each.role === 'werewolf' && each.seat !== me?.seat);
  return (
    <PrivateCard title="Your secret role">
      <p>
        <strong>{ROLE_NAMES[role]}</strong>
      </p>
      <p>{POWERS[role]}</p>
      {role === 'werewolf' && (
        <p>
          {pack.length > 0
            ? `Your pack: ${pack.map(({ seat }) => nameOf(seat)).join(', ')}.`
            : 'You are the only werewolf.'}
        </p>
      )}
      {view.findings.map(({ night, seat, wolf }) => (
        <p key={night}>
          Night {night}: {nameOf(seat)} is {wolf ? 'a werewolf' : 'not a werewolf'}.
        </p>
      ))}
    </PrivateCard>
  );
}

// --- Public information ---

const CAUSES: Record<View['news'][number]['cause'], string> = {
  night: 'taken in the night',
  vote: 'voted out',
  shot: 'taken by the Hunter',
  left: 'left the village',
};

function Werewolf({ pose }: { pose: Pose }) {
  return <Sprite sheet={useWerewolf().asset('werewolf.png')} pose={pose} />;
}

function News({ title }: { title: string }) {
  const { view } = useWerewolf();
  const roleOf = (seat: string) => view.players.find((each) => each.seat === seat)?.role;
  return (
    <Reveal title={title}>
      {view.news.length === 0 && (
        <p>{view.phase === 'verdict' ? 'Nobody leaves.' : 'Everyone is safe.'}</p>
      )}
      <ul style={plain}>
        {view.news.map(({ seat, cause }) => {
          const role = roleOf(seat);
          return (
            <li key={seat} style={row}>
              <PlayerName seat={seat} />
              <span>
                {CAUSES[cause]}
                {role && `, ${ROLE_NAMES[role]}`}
              </span>
              {role === 'werewolf' && <Werewolf pose="out" />}
            </li>
          );
        })}
      </ul>
    </Reveal>
  );
}

/** Everyone, with what this viewer may know about them. */
const VILLAGE = 'The village';
function Village({ title = VILLAGE }: { title?: string }) {
  const { view, viewer, players } = useWerewolf();
  // Players who are out get the full list further down instead.
  if (viewer.kind === 'out' && title === VILLAGE) return null;
  const knowsAll = viewer.kind === 'out' || view.phase === 'over';
  const people = view.players.flatMap(({ seat, alive, leaving, role }) => {
    const player = players.find((each) => each.seat === seat);
    if (!player) return [];
    // A living player's role would show on a phone that others can see.
    const shown = !alive || knowsAll ? role : undefined;
    const notes = [!alive && 'out', alive && leaving && 'leaving', shown && ROLE_NAMES[shown]];
    const won = view.winner && (role === 'werewolf') === (view.winner !== 'village');
    const pose: Pose = view.winner
      ? won
        ? 'cheer'
        : 'sad'
      : !alive
        ? 'out'
        : leaving
          ? 'sad'
          : 'idle';
    return [{ ...player, pose, note: notes.filter(Boolean).join(', ') }];
  });
  return (
    <section aria-label={title}>
      <h3>{title}</h3>
      <Lineup label={title} people={people} />
    </section>
  );
}

function RoleList() {
  const { roleList } = useWerewolf().view;
  if (!roleList) return <p>Nobody knows which roles are in play.</p>;
  return (
    <p>
      Roles in play:{' '}
      {roleList.map(({ role, count }) => `${count} × ${ROLE_NAMES[role]}`).join(', ')}.
    </p>
  );
}

function Votes() {
  const { votes } = useWerewolf().view;
  if (!votes?.length) return <p>Nobody voted.</p>;
  return (
    <section aria-label="Votes">
      <h3>Votes</h3>
      <ul style={plain}>
        {votes.map(({ seat, vote }) => (
          <li key={seat} style={row}>
            <PlayerName seat={seat} />
            <span>voted for</span>
            {vote ? <PlayerName seat={vote} /> : <span>nobody</span>}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Every night and day so far, in words. */
function Recap() {
  const { recap } = useWerewolf().view;
  const nameOf = useNames();
  if (!recap) return null;
  const deed: Record<Turn['task'], (target: string) => string | null> = {
    kill: (target) => `chose ${target} for the werewolves`,
    see: (target) => `looked into ${target}`,
    protect: (target) => `protected ${target}`,
    suspect: (target) => `suspected ${target}`,
    heal: (target) => `healed ${target}`,
    poison: (target) => `poisoned ${target}`,
    trust: (target) => `trusted ${target}`,
    vote: () => null,
    shoot: () => null,
    pass: () => null,
  };
  const lines = (answers: Record<string, Pick<Turn, 'task'> & { seat: string | null }>) =>
    Object.entries(answers).flatMap(([seat, { task, seat: target }]) => {
      const did = deed[task](nameOf(target));
      return did ? [`${nameOf(seat)} ${did}.`] : [];
    });
  const lost = (day: number, at: 'dawn' | 'vote') =>
    recap.deaths
      .filter((death) => death.day === day && death.at === at)
      .map(({ seat, cause }) => {
        const why = cause === 'poison' ? 'poisoned' : CAUSES[cause === 'wolves' ? 'night' : cause];
        return `${nameOf(seat)}: ${why}.`;
      });
  return (
    <section aria-label="What happened">
      <h3>What happened</h3>
      {recap.nights.map((night, index) => {
        const day = recap.days[index];
        return (
          <div key={index}>
            <Chapter title={`Night ${index + 1}`}>
              {[...lines(night.choices), ...lines(night.responses), ...lost(index + 1, 'dawn')]}
            </Chapter>
            {day && <Chapter title={`Day ${index + 1}`}>{lost(index + 1, 'vote')}</Chapter>}
          </div>
        );
      })}
    </section>
  );
}

function Chapter({ title, children }: { title: string; children: ReactNode[] }) {
  return (
    <>
      <h4>{title}</h4>
      {children.length === 0 && <p>Nothing happened.</p>}
      <ul>
        {children.map((line, index) => (
          <li key={index}>{line}</li>
        ))}
      </ul>
    </>
  );
}

export default defineClient({ Player, Display });
