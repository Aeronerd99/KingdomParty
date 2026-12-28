import { defineClient, useGame } from '@kingdom-party/sdk/client';
import {
  ChooseOption,
  Countdown,
  Lineup,
  PlayerName,
  Prompt,
  Reveal,
  Scoreboard,
  TextEntry,
} from '@kingdom-party/ui';
import type { ReactNode } from 'react';
import { MAX_LENGTH, POINTS } from './constants.ts';
import type game from './index.ts';
import type { Task, Unmasked, View } from './index.ts';

type During<Phase extends View['phase']> = Extract<View, { phase: Phase }>;

function Player() {
  const { view } = useGame<typeof game>();
  if (view.phase === 'write' && view.yours) return <Write view={view} tasks={view.yours} />;
  if (view.phase === 'judge' && view.judging) return <Judge view={view} />;
  return <Display />;
}

function Display() {
  const { viewer } = useGame<typeof game>();
  return (
    <>
      <Court />
      {viewer.kind === 'public' && <Courtiers />}
    </>
  );
}

/** Nothing here depends on who wrote or chose what until the scores do. */
function Courtiers() {
  const { view, players } = useGame<typeof game>();
  const best = view.phase === 'over' ? Math.max(1, ...view.scores.map(({ points }) => points)) : 0;
  const people = players.map((player) => {
    if (view.phase !== 'over') return player;
    const points = view.scores.find(({ seat }) => seat === player.seat)?.points ?? 0;
    const won = points >= best;
    return { ...player, pose: won ? ('cheer' as const) : ('idle' as const), note: won && 'Winner' };
  });
  return <Lineup label="The court" people={people} />;
}

function Court() {
  const { view } = useGame<typeof game>();
  switch (view.phase) {
    case 'write':
      return (
        <>
          <Prompt title="Answer in character">
            <RoundLine view={view} />
            <p>Everyone has two prompts on their phone, and a secret role for each.</p>
            <p>
              A favorite answer earns {POINTS.inCharacter} points from each judge who can tell who
              was speaking, and only {POINTS.favorite} from one who cannot.
            </p>
            <VoiceHint view={view} />
          </Prompt>
          <Countdown />
          <Written view={view} />
        </>
      );
    case 'judge':
      return <Duel view={view} />;
    case 'reveal':
      return <Unmasking view={view} />;
    case 'scores':
      return (
        <>
          <Prompt title={`After round ${view.round} of ${view.rounds}`}>
            {view.round + 1 === view.rounds && (
              <p>The next round is the last, and counts double!</p>
            )}
          </Prompt>
          <Scores rows={view.scores} title="Scores" />
        </>
      );
    case 'over':
      return <Ending view={view} />;
  }
}

const RoundLine = ({ view, children }: { view: View; children?: ReactNode }) => (
  <p>
    Round {view.round} of {view.rounds}
    {children}
    {view.double && ' · double points'}
  </p>
);

/** The voice has to be switched on by hand, or nobody would hear the answers. */
function VoiceHint({ view }: { view: View }) {
  if (!view.readAloud) return null;
  return (
    <p>
      The answers are read aloud. One device must be the voice: tap “Read aloud on this device” on
      the shared screen or the lead’s phone.
    </p>
  );
}

// --- Writing ---

function Write({ view, tasks }: { view: During<'write'>; tasks: Task[] }) {
  const { lead } = useGame<typeof game>();
  return (
    <>
      <Prompt title="Answer in character">
        <RoundLine view={view} />
        <p>Be funny, and let them hear who is speaking.</p>
        {lead && <VoiceHint view={view} />}
      </Prompt>
      <Countdown />
      {tasks.map((task, slot) => (
        <Answer key={slot} task={task} slot={slot} />
      ))}
      <Written view={view} />
    </>
  );
}

function Answer({ task, slot }: { task: Task; slot: number }) {
  const { send } = useGame<typeof game>();
  const { prompt, role, hint, avoid, answer, refused } = task;
  return (
    <section aria-label={`Prompt ${slot + 1}`} style={{ margin: '1.5rem 0' }}>
      <h3>{prompt}</h3>
      <p>
        You are the <strong>{role}</strong>. {hint}
      </p>
      <TextEntry
        label={`Your answer, without the word “${avoid}”`}
        maxLength={MAX_LENGTH}
        submitLabel={answer === null ? 'Send' : 'Send this instead'}
        submitAtEnd={answer === null}
        onSubmit={(text) => void send('write', { slot, text })}
      />
      {refused && <p role="alert">Not sent: it says “{avoid}”. Let them guess that part.</p>}
      {answer !== null && (
        <p role="status">
          Sent: <strong>{answer}</strong>
        </p>
      )}
    </section>
  );
}

const Written = ({ view }: { view: During<'write'> }) => (
  <p>
    {view.done} of {view.total} have sent both answers
  </p>
);

// --- Judging ---

const SIDES = ['first', 'second'];

function DuelPrompt({
  view,
  children,
}: {
  view: During<'judge' | 'reveal'>;
  children?: ReactNode;
}) {
  return (
    <Prompt title={view.prompt}>
      <RoundLine view={view}>
        {' '}
        · duel {view.duel} of {view.duels}
      </RoundLine>
      {children}
    </Prompt>
  );
}

const Judged = ({ view }: { view: During<'judge'> }) => (
  <p>
    {view.judged} of {view.judges} have judged
  </p>
);

/** For the display, for those who wrote these answers, and for people watching. */
function Duel({ view }: { view: During<'judge'> }) {
  const { answers, choices, yours } = view;
  return (
    <>
      <DuelPrompt view={view}>
        {yours ? (
          <p>
            This is your duel, so the others judge. You are the {yours.role}
            {answers[yours.side] !== null && `, with the ${SIDES[yours.side]} answer`}.
          </p>
        ) : (
          <p>Judges: choose the better answer, and say who was speaking in each.</p>
        )}
      </DuelPrompt>
      <Countdown />
      <ul aria-label="Answers" style={sideBySide}>
        {answers.map((text, side) => (
          <li key={side} style={card}>
            <Quote text={text} spoken={view.readAloud} />
          </li>
        ))}
      </ul>
      <section aria-label="The roles">
        <p>Two of these were speaking: {choices.join(' · ')}</p>
      </section>
      <Judged view={view} />
    </>
  );
}

function Quote({ text, spoken = false }: { text: string | null; spoken?: boolean }) {
  if (text === null) return <em>No answer</em>;
  return <strong style={large}>{spoken ? text : `“${text}”`}</strong>;
}

function Judge({ view }: { view: During<'judge'> }) {
  const { send } = useGame<typeof game>();
  const { answers, choices, favorite, matches, readAloud } = view;
  const contest = !answers.includes(null);
  const quote = (text: string) => (readAloud ? text : `“${text}”`);
  const roles = choices.map((label, value) => ({ value, label }));
  return (
    <>
      <DuelPrompt view={view} />
      <Countdown />
      {contest ? (
        <section>
          <h3>Which is better?</h3>
          <ChooseOption
            label="Better answer"
            options={answers.map((text, value) => ({ value, label: quote(text!) }))}
            chosen={favorite}
            onChoose={(side) => void send('favorite', side)}
          />
        </section>
      ) : (
        <p>Only one answer came in. Can you tell who was speaking?</p>
      )}
      {answers.map(
        (text, side) =>
          text !== null && (
            <section key={side}>
              <h3>{quote(text)}</h3>
              <p>Who was speaking?</p>
              <ChooseOption
                label={`Role for answer ${side + 1}`}
                options={roles}
                chosen={matches[side] ?? null}
                onChoose={(role) => void send('match', { side, role })}
              />
            </section>
          ),
      )}
      <Judged view={view} />
    </>
  );
}

// --- Reveals ---

function titleOf(sides: Unmasked[]): string {
  const [one, two] = sides as [Unmasked, Unmasked];
  if (one.text === null || two.text === null) {
    return `The ${(one.text === null ? two : one).role} stood alone`;
  }
  if (one.votes.length === two.votes.length) {
    return one.votes.length === 0 ? 'Nobody chose' : 'A draw!';
  }
  return `The ${(one.votes.length > two.votes.length ? one : two).role} wins the duel!`;
}

function Unmasking({ view }: { view: During<'reveal'> }) {
  const { viewer } = useGame<typeof game>();
  const earned =
    viewer.kind === 'player'
      ? view.gains.find(({ seat }) => seat === viewer.seat)?.points
      : undefined;
  return (
    <>
      <DuelPrompt view={view} />
      <Reveal title={titleOf(view.sides)}>
        <ul aria-label="Answers" style={sideBySide}>
          {view.sides.map((side, i) => (
            <li key={i} style={card}>
              <Speaker side={side} />
            </li>
          ))}
        </ul>
      </Reveal>
      {earned !== undefined && (
        <p>
          You earned {earned} {earned === 1 ? 'point' : 'points'} in this duel.
        </p>
      )}
    </>
  );
}

function Speaker({ side }: { side: Unmasked }) {
  const { text, seat, role, votes, knownTo, points } = side;
  const liked = (knew: boolean) => votes.filter((vote) => vote.knew === knew).map((v) => v.seat);
  return (
    <>
      <Quote text={text} />
      <div style={row}>
        <PlayerName seat={seat} />
        <span>as the {role}</span>
      </div>
      {text !== null && (
        <>
          <Seats label="Liked, and recognized, by" seats={liked(true)} />
          <Seats label="Liked by" seats={liked(false)} />
          <Seats
            label="Recognized by"
            seats={knownTo.filter((judge) => !liked(true).includes(judge))}
          />
          <p>
            +{points} {points === 1 ? 'point' : 'points'}
          </p>
        </>
      )}
    </>
  );
}

function Ending({ view }: { view: During<'over'> }) {
  const { players } = useGame<typeof game>();
  const best = view.scores[0]?.points ?? 0;
  const winners = view.scores
    .filter(({ points }) => points === best && best > 0)
    .map(({ seat }) => players.find((player) => player.seat === seat)?.name ?? 'Someone');
  const title =
    winners.length === 0
      ? 'Nobody scored'
      : `${winners.join(' and ')} ${winners.length === 1 ? 'wins' : 'win'}!`;
  return (
    <Reveal title={title}>
      <Scores rows={view.scores} title="Final scores" />
    </Reveal>
  );
}

function Seats({ label, seats }: { label: string; seats: string[] }) {
  if (seats.length === 0) return null;
  return (
    <div style={row}>
      <span>{label}</span>
      {seats.map((seat) => (
        <PlayerName key={seat} seat={seat} />
      ))}
    </div>
  );
}

interface ScoresProps {
  rows: { seat: string; points: number }[];
  title: string;
}
const Scores = ({ rows, title }: ScoresProps) => (
  <Scoreboard title={title} rows={rows.map(({ seat, points }) => ({ seat, score: points }))} />
);

const large = { fontSize: '1.25em', overflowWrap: 'anywhere' } as const;
const sideBySide = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(14rem, 1fr))',
  gap: '1rem',
  listStyle: 'none',
  margin: '1rem 0',
  padding: 0,
} as const;
const card = { borderTop: '2px solid currentColor', paddingTop: '0.75rem' } as const;
const row = {
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: '0.25rem 0.75rem',
  margin: '0.5rem 0',
} as const;

export default defineClient({ Player, Display });
