import { defineClient, useGame } from '@kingdom-party/sdk/client';
import {
  Button,
  ChooseOption,
  Countdown,
  Lineup,
  Narration,
  PlayerName,
  PrivateCard,
  Prompt,
  Reveal,
  Scoreboard,
  Vote,
} from '@kingdom-party/ui';
import { useState, type ReactNode } from 'react';
import { POINTS } from './constants.ts';
import type game from './index.ts';
import type { Card, Kind, Part, Row, View } from './index.ts';

type During<Phase extends View['phase']> = Extract<View, { phase: Phase }>;

function Player() {
  const { view, viewer } = useGame<typeof game>();
  if (viewer.kind !== 'player') return <Feast />;
  switch (view.phase) {
    case 'arrive':
      return <Arriving view={view} />;
    case 'feast':
      return <Feasting view={view} />;
    case 'vote':
      return <Voting view={view} />;
    case 'guess':
      return view.options ? <Guessing view={view} options={view.options} /> : <Feast />;
    default:
      return <Feast />;
  }
}

function Display() {
  return (
    <>
      <Feast />
      <Guests />
    </>
  );
}

/** Says nothing about anyone until the round is over. */
function Guests() {
  const { view, players } = useGame<typeof game>();
  const best = view.phase === 'over' ? Math.max(1, ...view.scores.map(({ points }) => points)) : 0;
  const people = players.map((player) => {
    if (view.phase === 'reveal' && view.thrown.includes(player.seat)) {
      return { ...player, pose: 'sad' as const, note: 'Thrown out' };
    }
    if (view.phase === 'over') {
      const points = view.scores.find(({ seat }) => seat === player.seat)?.points ?? 0;
      if (points >= best) return { ...player, pose: 'cheer' as const, note: 'Winner' };
    }
    return player;
  });
  return <Lineup label="The guests" people={people} />;
}

/** For the display and for people watching. */
function Feast() {
  const { view } = useGame<typeof game>();
  switch (view.phase) {
    case 'arrive':
      return (
        <>
          <Prompt title="Read your invitation">
            <RoundLine view={view} />
            <p>It is on your phone. Show it to nobody.</p>
            <ListHint view={view} />
          </Prompt>
          <Countdown />
          <p>
            {view.ready} of {view.total} are ready
          </p>
        </>
      );
    case 'feast':
      return (
        <>
          <FeastPrompt view={view} />
          <Places view={view} />
        </>
      );
    case 'vote':
      return (
        <>
          <VotePrompt view={view} />
          <p>
            {view.voted} of {view.total} have voted
          </p>
        </>
      );
    case 'guess':
      return <Caught view={view} />;
    case 'reveal':
      return <Unmasking view={view} />;
    case 'scores':
      return (
        <>
          <Prompt title={`After round ${view.round} of ${view.rounds}`}>
            <p>From now on, the guest list could be any of the four kinds.</p>
          </Prompt>
          <Scores view={view} title="Scores" />
        </>
      );
    case 'over':
      return <Ending view={view} />;
  }
}

const RoundLine = ({ view }: { view: View }) => (
  <p>
    Round {view.round} of {view.rounds}
  </p>
);

function ListHint({ view }: { view: View }) {
  const intruders = view.limit === 1 ? 'One guest was not invited' : 'Two guests were not invited';
  if (!view.anyList) return <p>{intruders}, and does not know where the feast is.</p>;
  return (
    <p>
      The guest list is secret. There may be {view.limit === 1 ? 'an intruder' : 'two intruders'}, a
      lost guest who was told the wrong place, a Fool who wants to be thrown out, or nobody to find
      at all.
    </p>
  );
}

// --- The invitation ---

function Invitation({ card, view }: { card: Card | null; view: View }) {
  if (!card) return null;
  return (
    <PrivateCard title="Your invitation">
      {card.part === 'intruder' ? (
        <p>
          <strong>You were not invited!</strong> Find out where the feast is, and let nobody notice.
          {view.limit > 1 && ' There is another intruder, and neither of you knows who.'}
        </p>
      ) : (
        <p>
          The feast is here: <strong>{card.place}</strong>
        </p>
      )}
      {card.part === 'fool' && (
        <p>
          <strong>You are the Fool.</strong> You score only if they throw you out.
        </p>
      )}
      <p>
        You are <strong>{card.character}</strong>. Answer in character.
      </p>
      {card.ruledOut.length > 0 && <p>It is not: {card.ruledOut.join(', ')}.</p>}
    </PrivateCard>
  );
}

function Arriving({ view }: { view: During<'arrive'> }) {
  const { send } = useGame<typeof game>();
  return (
    <>
      <Prompt title="Read your invitation">
        <RoundLine view={view} />
        <ListHint view={view} />
      </Prompt>
      <Countdown />
      <Invitation card={view.card} view={view} />
      <Button look="main" disabled={view.yourReady} onClick={() => void send('ready', true)}>
        {view.yourReady ? 'Waiting for the others' : 'I am ready'}
      </Button>
      <p>
        {view.ready} of {view.total} are ready
      </p>
    </>
  );
}

// --- The feast ---

function FeastPrompt({ view }: { view: During<'feast'> }) {
  const { step } = useGame<typeof game>();
  return (
    <>
      <Prompt title="Question each other">
        <RoundLine view={view} />
        <p>
          {view.first ? <PlayerName seat={view.first} /> : 'Anyone'} asks somebody a question.
          Whoever answers asks next.
        </p>
      </Prompt>
      <Countdown id={step} />
      {view.decree && (
        <section aria-label="The host decrees">
          <h3>The host decrees</h3>
          <Narration>{view.decree}</Narration>
        </section>
      )}
    </>
  );
}

function Places({ view }: { view: During<'feast'> }) {
  return (
    <section aria-label="Where the feast could be">
      <h3>Where the feast could be</h3>
      <ul style={columns}>
        {view.places.map((place) => (
          <li key={place}>{place.replace(/^The /, '')}</li>
        ))}
      </ul>
    </section>
  );
}

function Feasting({ view }: { view: During<'feast'> }) {
  const { send } = useGame<typeof game>();
  return (
    <>
      <FeastPrompt view={view} />
      <Invitation card={view.card} view={view} />
      {view.ideas && (
        <section aria-label="You could ask">
          <h3>You could ask</h3>
          <ul>
            {view.ideas.map((idea) => (
              <li key={idea}>{idea}</li>
            ))}
          </ul>
          <Button onClick={() => void send('ideas', true)}>Other ideas</Button>
        </section>
      )}
      <Places view={view} />
      <Button onClick={() => void send('ready', !view.yourReady)}>
        {view.yourReady ? 'Keep talking after all' : 'I am ready to vote'}
      </Button>
      <p>
        {view.ready} of the {view.needed} needed to vote now are ready
      </p>
    </>
  );
}

// --- The vote ---

function VotePrompt({ view }: { view: During<'vote'> }) {
  return (
    <>
      <Prompt title="Who does not belong here?">
        <RoundLine view={view} />
        <p>
          {view.limit === 1
            ? 'The guest with the most votes is thrown out. '
            : 'The two guests with the most votes are thrown out. '}
          A right vote earns {POINTS.rightVote} points.
        </p>
        {view.mayTrust && <p>If you think all were invited, say that everyone belongs here.</p>}
      </Prompt>
      <Countdown />
    </>
  );
}

function Voting({ view }: { view: During<'vote'> }) {
  const { send } = useGame<typeof game>();
  return (
    <>
      <VotePrompt view={view} />
      <Vote
        seats={view.choices}
        chosen={view.yourVote}
        onVote={(seat) => void send('vote', seat)}
        allowSkip={view.mayTrust}
        skipLabel="Everyone belongs here"
        skipped={view.haveVoted && view.yourVote === null}
        progress={{ voted: view.voted, total: view.total }}
      />
      <Invitation card={view.card} view={view} />
    </>
  );
}

// --- Caught ---

function Caught({ view }: { view: During<'guess'> }) {
  return (
    <>
      <Prompt title="Caught!">
        <p>
          <Names seats={view.caught} /> {view.caught.length === 1 ? 'does' : 'do'} not belong here.
        </p>
        <p>One last chance: name the place for {POINTS.namedPlace} points. No hints!</p>
      </Prompt>
      <Countdown />
    </>
  );
}

interface GuessingProps {
  view: During<'guess'>;
  options: { value: number; label: string }[];
}
function Guessing({ view, options }: GuessingProps) {
  const { send } = useGame<typeof game>();
  const [chosen, setChosen] = useState<number | null>(null);
  const name = options.find(({ value }) => value === chosen)?.label;
  return (
    <>
      <Prompt title="They threw you out!">
        {view.believed && (
          <p>
            You were the lost guest. You were told {view.believed}, but the others were somewhere
            else.
          </p>
        )}
        <p>Where is the feast? Name it for {POINTS.namedPlace} points.</p>
      </Prompt>
      <Countdown />
      <ChooseOption label="Places" options={options} chosen={chosen} onChoose={setChosen} />
      <div style={sticky}>
        <Button
          look="main"
          disabled={chosen === null}
          onClick={() => chosen !== null && void send('guess', chosen)}
        >
          {name ? `Say “${name}”` : 'Choose a place'}
        </Button>
      </div>
    </>
  );
}

// --- Reveals ---

const LISTS: Record<Kind, string> = {
  intruder: 'The Intruder',
  lost: 'The Lost Guest',
  fool: 'The Fool',
  invited: 'All Invited',
};
const PARTS: Record<Part, string | null> = {
  guest: null,
  lost: 'the lost guest',
  intruder: 'an intruder',
  fool: 'the Fool',
};

function explain({ kind, mistakenFor }: During<'reveal'>, rows: Row[]): ReactNode {
  const seats = rows.filter(({ part }) => part !== 'guest' && part !== 'fool').map((r) => r.seat);
  switch (kind) {
    case 'lost':
      return (
        <>
          <Names seats={seats} /> never knew: their invitation said {mistakenFor}.
        </>
      );
    case 'invited':
      return 'There was nobody to find. You all belonged here.';
    default:
      return (
        <>
          <Names seats={seats} /> {seats.length === 1 ? 'was' : 'were'} not invited.
        </>
      );
  }
}

function Unmasking({ view }: { view: During<'reveal'> }) {
  return (
    <Reveal title={`It was ${view.place.replace(/^The /, 'the ')}!`}>
      <p>
        <strong>{LISTS[view.kind]}.</strong>{' '}
        {view.fled
          ? 'The uninvited guest left the game, so this round earns nothing.'
          : explain(view, view.rows)}
      </p>
      {!view.fled && (
        <p>
          {view.thrown.length === 0 ? (
            'Nobody was thrown out.'
          ) : (
            <>
              Thrown out: <Names seats={view.thrown} />
            </>
          )}
        </p>
      )}
      <ul aria-label="The guests" style={grid}>
        {view.rows.map((guest) => (
          <li key={guest.seat} style={cell}>
            <div style={row}>
              <PlayerName seat={guest.seat} />
              {!view.fled && <strong>+{guest.points}</strong>}
            </div>
            <div>
              {PARTS[guest.part] && <strong>{PARTS[guest.part]}, </strong>}
              {guest.character}
            </div>
            {!view.fled && <Voted guest={guest} />}
            {guest.guess && <div>Guessed {guest.guess}</div>}
          </li>
        ))}
      </ul>
    </Reveal>
  );
}

function Voted({ guest }: { guest: Row }) {
  const { players } = useGame<typeof game>();
  if (!guest.voted) return <div>Did not vote</div>;
  if (guest.vote === null) return <div>Trusted everyone</div>;
  return <div>Accused {players.find(({ seat }) => seat === guest.vote)?.name ?? 'someone'}</div>;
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
      <Scores view={view} title="Final scores" />
    </Reveal>
  );
}

const Names = ({ seats }: { seats: string[] }) =>
  seats.map((seat, i) => (
    <span key={seat}>
      {i > 0 && ' and '}
      <PlayerName seat={seat} />
    </span>
  ));

const Scores = ({ view, title }: { view: During<'scores'> | During<'over'>; title: string }) => (
  <Scoreboard
    title={title}
    rows={view.scores.map(({ seat, points }) => ({ seat, score: points }))}
  />
);

const columns = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fill, minmax(10rem, 1fr))',
  gap: '0.1rem 0.75rem',
  fontSize: '0.8em',
  listStyle: 'none',
  margin: '0.5rem 0 1rem',
  padding: 0,
} as const;
const grid = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(13rem, 1fr))',
  gap: '0.75rem 1rem',
  listStyle: 'none',
  margin: '1rem 0',
  padding: 0,
  textAlign: 'left',
} as const;
const cell = { borderTop: '2px solid currentColor', paddingTop: '0.5rem' } as const;
const row = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '0.5rem',
} as const;
const sticky = { position: 'sticky', bottom: '0.5rem', margin: '1rem 0' } as const;

export default defineClient({ Player, Display });
