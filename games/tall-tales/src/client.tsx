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
import type { Answer, View } from './index.ts';

type During<Phase extends View['phase']> = Extract<View, { phase: Phase }>;

const HINTS: Record<View['kind'], string> = {
  noun: 'It is a noun. Yours could start with “a” or “the”.',
  verb: 'It is a verb. Yours could start with “to”.',
  adjective: 'It is an adjective: a word that describes something.',
};

function Player() {
  const { view, viewer } = useGame<typeof game>();
  if (viewer.kind === 'player' && view.phase === 'write') return <Write view={view} />;
  if (viewer.kind === 'player' && view.phase === 'vote') return <Choose view={view} />;
  return <Display />;
}

function Display() {
  const { viewer } = useGame<typeof game>();
  return (
    <>
      <Tale />
      {viewer.kind === 'public' && <Tellers />}
    </>
  );
}

/** Nothing here depends on who wrote or chose what until the scores do. */
function Tellers() {
  const { view, players } = useGame<typeof game>();
  const best = view.phase === 'over' ? Math.max(1, ...view.scores.map(({ points }) => points)) : 0;
  const people = players.map((player) => {
    if (view.phase !== 'over') return player;
    const points = view.scores.find(({ seat }) => seat === player.seat)?.points ?? 0;
    const won = points >= best;
    return { ...player, pose: won ? ('cheer' as const) : ('idle' as const), note: won && 'Winner' };
  });
  return <Lineup label="The storytellers" people={people} />;
}

function Tale() {
  const { view } = useGame<typeof game>();
  switch (view.phase) {
    case 'write':
      return (
        <>
          <Word view={view}>
            <p>Everyone is inventing a meaning for this word on their phone.</p>
            <p>{HINTS[view.kind]}</p>
            <VoiceHint view={view} />
          </Word>
          <Countdown />
          <Written view={view} />
        </>
      );
    case 'vote':
      return (
        <>
          <Word view={view}>
            <p>
              {view.readAloud
                ? `Listen to the ${view.options.length} answers. One is the real meaning: choose its number on your phone.`
                : 'One of these is the real meaning. Choose on your phone.'}
            </p>
            <VoiceHint view={view} />
          </Word>
          <Countdown />
          <ul hidden={view.readAloud} aria-label="Answers" style={plain}>
            {view.options.map((text) => (
              <li key={text} style={{ margin: '0.75rem 0' }}>
                {text}
              </li>
            ))}
          </ul>
          <Voted view={view} />
        </>
      );
    case 'fake':
      return (
        <>
          <Word view={view} />
          <Reveal title={`${nameFor(view.answer)} is a tall tale!`}>
            <Writers answer={view.answer} />
            <Seats label="It fooled" seats={view.answer.voters} />
          </Reveal>
        </>
      );
    case 'truth':
      return <Truth view={view} />;
    case 'scores':
      return (
        <>
          <Prompt title={`After round ${view.round} of ${view.rounds}`} />
          <Scores rows={view.scores} title="Scores" />
        </>
      );
    case 'over':
      return <Ending view={view} />;
  }
}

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

const nameFor = ({ number, text }: Answer) =>
  number === null ? `“${text}”` : `Answer ${number}, “${text}”,`;

function Word({ view, children }: { view: View; children?: ReactNode }) {
  return (
    <Prompt title={view.word}>
      <p>
        Round {view.round} of {view.rounds} · {view.kind}
      </p>
      {children}
    </Prompt>
  );
}

function Write({ view }: { view: During<'write'> }) {
  const { send, lead } = useGame<typeof game>();
  return (
    <>
      <Word view={view}>
        <p>Invent a meaning that will fool the others. {HINTS[view.kind]}</p>
        {lead && <VoiceHint view={view} />}
      </Word>
      <Countdown />
      <TextEntry
        label="Your meaning"
        maxLength={MAX_LENGTH}
        submitLabel={view.yours === null ? 'Send' : 'Send this instead'}
        submitAtEnd={view.yours === null}
        onSubmit={(text) => void send('write', text)}
      />
      {view.yours !== null && (
        <p role="status">
          Sent: <strong>{view.yours}</strong>
        </p>
      )}
      <Written view={view} />
    </>
  );
}

function Choose({ view }: { view: During<'vote'> }) {
  const { send, lead } = useGame<typeof game>();
  const { options, yours } = view;
  return (
    <>
      <Word view={view}>
        <p>Which is the real meaning?</p>
        {lead && <VoiceHint view={view} />}
        {yours !== null && (
          <p>
            {view.readAloud
              ? `Yours is ${options[yours]}.`
              : `Yours is in the list too: “${options[yours]}”`}
          </p>
        )}
        {view.knew && (
          <p>What you wrote is right, or very close! Choose the real meaning to score.</p>
        )}
      </Word>
      <Countdown />
      <ChooseOption
        label="Answers"
        options={options
          .map((label, value) => ({ value, label }))
          .filter(({ value }) => value !== yours)}
        chosen={view.yourVote}
        onChoose={(id) => void send('vote', id)}
      />
      <Voted view={view} />
    </>
  );
}

const Written = ({ view }: { view: During<'write'> }) => (
  <p>
    {view.written} of {view.total} have written one
  </p>
);
const Voted = ({ view }: { view: During<'vote'> }) => (
  <p>
    {view.voted} of {view.total} have chosen
  </p>
);

// --- Reveals ---

function Writers({ answer: { authors, meaningOf } }: { answer: Answer }) {
  if (meaningOf) return <p>It is the real meaning of “{meaningOf}”.</p>;
  return <Seats label="Written by" seats={authors} />;
}

function Truth({ view }: { view: During<'truth'> }) {
  const { answer, fakes, gains } = view;
  return (
    <>
      <Word view={view} />
      <Reveal title={answer.text}>
        <p>{answer.number !== null && `Answer ${answer.number}. `}That is the real meaning.</p>
        {answer.voters.length > 0 ? (
          <Seats label="Found by" seats={answer.voters} />
        ) : (
          <p>Nobody found it.</p>
        )}
        {answer.authors.length > 0 && <Seats label="Already known to" seats={answer.authors} />}
      </Reveal>
      <Scores rows={gains} title="Points this round" plus />
      <section aria-label="The tall tales">
        <h3>The tall tales</h3>
        <ul style={plain}>
          {fakes.map((fake) => (
            <li key={fake.text} style={{ margin: '0.75rem 0' }}>
              “{fake.text}”
              <Writers answer={fake} />
            </li>
          ))}
        </ul>
      </section>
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
      <p>
        {POINTS.found} points for finding the real meaning, {POINTS.fooled} for each player fooled,
        and {POINTS.knew} more for writing the real meaning yourself.
      </p>
    </Reveal>
  );
}

function Seats({ label, seats }: { label: string; seats: string[] }) {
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
  plus?: boolean;
}
const Scores = ({ rows, title, plus = false }: ScoresProps) => (
  <Scoreboard
    title={title}
    rows={rows.map(({ seat, points }) => ({ seat, score: plus ? `+${points}` : points }))}
  />
);

const plain = { listStyle: 'none', margin: 0, padding: 0 } as const;
const row = {
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: '0.25rem 0.75rem',
  margin: '0.5rem 0',
} as const;

export default defineClient({ Player, Display });
