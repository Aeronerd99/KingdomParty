import { defineClient, useGame, useSecondsLeft } from '@kingdom-party/sdk/client';
import {
  Button,
  ChooseOption,
  Countdown,
  Lineup,
  PlayerName,
  PrivateCard,
  Prompt,
  Reveal,
  Scoreboard,
  TextEntry,
} from '@kingdom-party/ui';
import { useEffect, useEffectEvent, useState } from 'react';
import {
  ANTE,
  FLOOR,
  FORGED,
  HIGHEST_GUESS,
  inWords,
  MOST_BANNERS,
  MOST_BET,
} from './constants.ts';
import type game from './index.ts';
import type { Banner, Bet, Gain, View } from './index.ts';

type During<Phase extends View['phase']> = Extract<View, { phase: Phase }>;

function Player() {
  const { view, viewer } = useGame<typeof game>();
  if (viewer.kind !== 'player') return <Treasury />;
  switch (view.phase) {
    case 'count':
      return <Counting view={view} />;
    case 'guess':
      return <Guessing view={view} />;
    case 'bet':
      return <Betting view={view} />;
    default:
      return <Treasury />;
  }
}

function Display() {
  return (
    <>
      <Treasury />
      <Court />
    </>
  );
}

function Court() {
  const { view, players } = useGame<typeof game>();
  const best = view.phase === 'over' ? Math.max(1, ...view.scores.map(({ gold }) => gold)) : 0;
  const people = players.map((player) => {
    if (view.phase === 'reveal' && view.winner !== null) {
      const wrote = view.banners[view.winner]!.seats.includes(player.seat);
      if (wrote) return { ...player, pose: 'cheer' as const, note: 'Best guess' };
    }
    if (view.phase === 'over') {
      const gold = view.scores.find(({ seat }) => seat === player.seat)?.gold ?? 0;
      if (gold >= best) return { ...player, pose: 'cheer' as const, note: 'Richest' };
    }
    return player;
  });
  return <Lineup label="The court" people={people} />;
}

/** For the display and for people watching. */
function Treasury() {
  const { view } = useGame<typeof game>();
  switch (view.phase) {
    case 'count':
      return (
        <>
          <CountPrompt view={view} />
          <Done view={view} what="have answered" />
        </>
      );
    case 'guess':
      return (
        <>
          <GuessPrompt view={view} />
          <Done view={view} what="have guessed" />
        </>
      );
    case 'bet':
      return (
        <>
          <BetPrompt view={view} />
          <ul aria-label="Banners" style={row}>
            {view.banners.map((banner, i) => (
              <li key={i} style={cell}>
                <BannerFace banner={banner} year={view.year} />
              </li>
            ))}
          </ul>
          <Done view={view} what="have placed their bets" />
        </>
      );
    case 'reveal':
      return <Answer view={view} />;
    case 'over':
      return <Ending view={view} />;
  }
}

const Done = ({ view, what }: { view: { done: number; total: number }; what: string }) => (
  <p>
    {view.done} of {view.total} {what}
  </p>
);

const Turn = ({ view }: { view: View }) => (
  <p>
    Question {view.question} of {view.questions} · {view.pot} gold in the pot
  </p>
);

// --- A question about the table ---

function CountPrompt({ view }: { view: During<'count'> }) {
  return (
    <>
      <Prompt title={view.text}>
        <Turn view={view} />
        <p>
          Answer for yourself, in secret. Only the total of all your answers is ever shown, and you
          will bet on it.
        </p>
      </Prompt>
      <Countdown />
    </>
  );
}

function Counting({ view }: { view: During<'count'> }) {
  const { send } = useGame<typeof game>();
  return (
    <>
      <CountPrompt view={view} />
      <NumberEntry
        label="Your own number"
        most={view.most}
        yours={view.yours}
        year={false}
        onSend={(number) => void send('number', number)}
      />
      <Done view={view} what="have answered" />
    </>
  );
}

// --- Guessing ---

function GuessPrompt({ view }: { view: During<'guess'> }) {
  return (
    <>
      <Prompt title={view.counted === null ? view.text : 'What do you all add up to?'}>
        <Turn view={view} />
        {view.counted !== null && (
          <p>
            “{view.text}” Guess the total of the {view.counted} answers.
          </p>
        )}
        <p>The closest guess without going over wins the pot.</p>
      </Prompt>
      <Countdown />
    </>
  );
}

function Guessing({ view }: { view: During<'guess'> }) {
  const { send } = useGame<typeof game>();
  return (
    <>
      <GuessPrompt view={view} />
      <Secret view={view} />
      <NumberEntry
        label={view.counted === null ? 'Your guess' : 'Your guess at the total'}
        most={HIGHEST_GUESS}
        yours={view.yours}
        year={view.year}
        onSend={(guess) => void send('guess', guess)}
      />
      <Done view={view} what="have guessed" />
    </>
  );
}

interface NumberEntryProps {
  label: string;
  most: number;
  yours: number | null;
  year: boolean;
  onSend: (value: number) => void;
}
function NumberEntry({ label, most, yours, year, onSend }: NumberEntryProps) {
  const [tooMuch, setTooMuch] = useState(false);
  return (
    <>
      <TextEntry
        label={label}
        digits
        maxLength={String(most).length}
        submitLabel={yours === null ? 'Send' : 'Change it'}
        submitAtEnd={yours === null}
        onSubmit={(text) => {
          const value = Number(text);
          setTooMuch(value > most);
          if (value <= most) onSend(value);
        }}
      />
      {tooMuch && <p role="alert">The most you may say is {inWords(most)}.</p>}
      {yours !== null && (
        <p role="status">
          You said <strong>{inWords(yours, year)}</strong>.
        </p>
      )}
    </>
  );
}

/** Everyone has one, so that opening it gives nobody away. */
function Secret({ view }: { view: During<'guess'> | During<'bet'> }) {
  const { note, year } = view;
  if (!note) return null;
  return (
    <PrivateCard title="A sealed letter">
      {note.forger ? (
        <>
          <p>
            <strong>You are the Forger!</strong> The answer is somewhere from{' '}
            <strong>{inWords(note.low, year)}</strong> to{' '}
            <strong>{inWords(note.high, year)}</strong>.
          </p>
          <p>Lead the others astray: if most of their gold is wrong, you earn {FORGED}.</p>
        </>
      ) : (
        <p>You are not the Forger this time. Somebody else is, so mind whom you believe.</p>
      )}
    </PrivateCard>
  );
}

// --- Betting ---

function BetPrompt({ view }: { view: During<'bet'> }) {
  return (
    <>
      <Prompt title={view.kind === 'table' ? 'What do you all add up to?' : view.text}>
        <Turn view={view} />
        {view.kind === 'table' && <p>“{view.text}”</p>}
        <p>
          Bet on the closest guess that is not too high. Argue, boast and bluff!
          {view.mayStake && ' This is the last question: you may stake the rest of your gold too.'}
        </p>
      </Prompt>
      <Countdown />
    </>
  );
}

const faceOf = ({ guess }: Banner, year: boolean) =>
  guess === null ? 'Lower than all' : inWords(guess, year);

/** Long numbers get smaller, so that they never break in two. */
function Face({ banner, year }: { banner: Banner; year: boolean }) {
  const face = faceOf(banner, year);
  if (banner.guess === null) return <strong>{face}</strong>;
  const fontSize = `${Math.min(1.5, 7 / face.length)}em`;
  return <strong style={{ fontSize, whiteSpace: 'nowrap' }}>{face}</strong>;
}

function Names({ seats, before = '' }: { seats: string[]; before?: string }) {
  const { players } = useGame<typeof game>();
  const names = seats.map((seat) => players.find((player) => player.seat === seat)?.name);
  return <small>{seats.length > 0 && before + names.filter(Boolean).join(', ')}</small>;
}

function BannerFace({ banner, year }: { banner: Banner; year: boolean }) {
  return (
    <>
      <Face banner={banner} year={year} />
      <div>{banner.odds} to 1</div>
      <Names seats={banner.seats} />
    </>
  );
}

const SHARES = ['None', 'A quarter', 'Half', 'All'];
const DIVIDERS = [Infinity, 4, 2, 1];

type Bets = Bet['on'];
const sum = (bets: Bets) => bets.reduce((total, { gold }) => total + gold, 0);

function Betting({ view }: { view: During<'bet'> }) {
  const { send } = useGame<typeof game>();
  const { banners, yours, gold, year } = view;
  const [on, setOn] = useState<Bets>(yours?.on ?? []);
  const [share, setShare] = useState(0);
  const [staked, setStaked] = useState<number | null>(yours?.stake?.banner ?? null);
  const most = Math.min(MOST_BET, gold);
  const left = gold - sum(on);
  const shareOf = (index: number) => Math.floor(left / DIVIDERS[index]!);
  const stake = shareOf(share);
  const bet: Bet = {
    on,
    stake: stake > 0 && staked !== null ? { banner: staked, gold: stake } : null,
  };
  const isPlaced = JSON.stringify(bet) === JSON.stringify(yours);
  const place = () => void send('bet', bet);

  /** Starts with a little, or takes the bet away again. A new banner replaces the older of two. */
  const toggle = (banner: number) => {
    if (on.some((each) => each.banner === banner)) {
      setOn(on.filter((each) => each.banner !== banner));
      return;
    }
    const kept = on.slice(-(MOST_BANNERS - 1));
    // Makes room if everything is on the other one.
    const room = kept.map((each) => ({ ...each, gold: Math.min(each.gold, most - 1) }));
    if (most < 2) setOn([{ banner, gold: 1 }]);
    else setOn([...room, { banner, gold: Math.min(ANTE, most - sum(room)) }]);
  };
  const change = (banner: number, amount: number) =>
    setOn(on.map((each) => (each.banner === banner ? { banner, gold: amount } : each)));

  return (
    <>
      <BetPrompt view={view} />
      <AtTheEnd act={() => !isPlaced && (on.length > 0 || bet.stake) && place()} />
      <Secret view={view} />
      <p>
        You have <strong>{inWords(gold)} gold</strong>. Tap one or two banners and bet up to {most}{' '}
        in all. A wrong bet is lost.
      </p>
      <div role="group" aria-label="Banners" style={list}>
        {banners.map((banner, i) => {
          const here = on.find((each) => each.banner === i)?.gold ?? 0;
          const face = faceOf(banner, year);
          return (
            <div key={i} style={{ display: 'grid' }}>
              <Button look={here > 0 ? 'main' : 'plain'} onClick={() => toggle(i)}>
                <span style={choice}>
                  <strong style={banner.guess === null ? undefined : large}>{face}</strong>
                  <Names seats={banner.seats} />
                  <span>{banner.odds} to 1</span>
                  <strong>{here > 0 ? `${here} gold` : ''}</strong>
                </span>
              </Button>
              {here > 0 && (
                <input
                  type="range"
                  aria-label={`Gold on ${face}`}
                  style={slider}
                  min={1}
                  max={Math.max(1, most - sum(on) + here)}
                  value={here}
                  onChange={({ target }) => change(i, Number(target.value))}
                />
              )}
            </div>
          );
        })}
      </div>
      {view.mayStake && left > 0 && (
        <section aria-label="Double or nothing">
          <h3>Double or nothing</h3>
          <p>
            You have {inWords(left)} gold left. Whatever you stake is doubled if you are right, and
            lost if you are wrong.
          </p>
          <ChooseOption
            label="How much"
            options={SHARES.map((label, value) => ({
              value,
              label: value === 0 ? label : `${label}: ${inWords(shareOf(value))}`,
            })).filter(({ value }) => value === 0 || shareOf(value) > 0)}
            chosen={share}
            onChoose={setShare}
          />
          {stake > 0 && (
            <>
              <p>Stake {inWords(stake)} on:</p>
              <ChooseOption
                label="Stake on"
                options={banners.map((banner, value) => ({ value, label: faceOf(banner, year) }))}
                chosen={staked}
                onChoose={setStaked}
              />
            </>
          )}
        </section>
      )}
      <div style={sticky}>
        <Button look="main" disabled={isPlaced || (stake > 0 && staked === null)} onClick={place}>
          {placeLabel(isPlaced, yours !== null, on.length > 0 || stake > 0)}
        </Button>
      </div>
      <Done view={view} what="have placed their bets" />
    </>
  );
}

function placeLabel(isPlaced: boolean, hasPlaced: boolean, isSomething: boolean): string {
  if (isPlaced) return isSomething ? 'Bets placed' : 'You bet nothing';
  if (hasPlaced) return 'Change my bets';
  return isSomething ? 'Place my bets' : 'Bet nothing';
}

/** Whatever was chosen counts, even if the player forgot to send it. */
function AtTheEnd({ act }: { act: () => void }) {
  const { paused } = useGame<typeof game>();
  const seconds = useSecondsLeft();
  const ending = seconds !== null && seconds <= 1 && !paused;
  const actNow = useEffectEvent(act);
  useEffect(() => {
    if (ending) actNow();
  }, [ending]);
  return null;
}

// --- The answer ---

/** What changed besides the ante, which everyone pays. */
function explain({ bets, pot, forged, staked }: Gain): string {
  const signed = (gold: number) => (gold > 0 ? `+${inWords(gold)}` : `−${inWords(-gold)}`);
  const parts = [
    bets !== 0 && `bets ${signed(bets)}`,
    pot > 0 && `pot +${pot}`,
    forged > 0 && `forgery +${forged}`,
    staked !== 0 && `stake ${signed(staked)}`,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(', ') : 'no change';
}

function Answer({ view }: { view: During<'reveal'> }) {
  const { answer, year, banners, winner, forger, source } = view;
  return (
    <Reveal
      title={view.kind === 'table' ? `You add up to ${inWords(answer)}` : inWords(answer, year)}
    >
      <p>
        {view.text} {source && <small>(Source: “{source}”, Wikipedia)</small>}
      </p>
      {winner === null ? (
        <p>{banners.length === 0 ? 'Nobody guessed.' : 'Nobody was right.'}</p>
      ) : (
        <ul aria-label="Banners" style={row}>
          {banners.map((banner, i) => (
            <li key={i} style={i === winner ? won : lost}>
              <Face banner={banner} year={year} />
              <div>{i === winner ? `Wins, ${banner.odds} to 1` : `${banner.odds} to 1`}</div>
              <Names seats={banner.backers} before="Bets: " />
            </li>
          ))}
        </ul>
      )}
      {forger && (
        <p>
          <PlayerName seat={forger} /> was the Forger.
        </p>
      )}
      <ul aria-label="Gold" style={purse}>
        {view.rows.map(({ seat, gold, gain }) => (
          <li key={seat} style={line}>
            <span style={{ flexShrink: 0 }}>
              <PlayerName seat={seat} />
            </span>
            <span style={{ textAlign: 'right' }}>
              <strong>{inWords(gold)}</strong> <small>({explain(gain)})</small>
            </span>
          </li>
        ))}
      </ul>
      {view.question < view.questions && (
        <p>
          <small>
            Next, everyone pays {ANTE} into the pot. The king tops up anyone with less than {FLOOR}.
          </small>
        </p>
      )}
    </Reveal>
  );
}

function Ending({ view }: { view: During<'over'> }) {
  const { players } = useGame<typeof game>();
  const best = view.scores[0]?.gold ?? 0;
  const winners = view.scores
    .filter(({ gold }) => gold === best && best > 0)
    .map(({ seat }) => players.find((player) => player.seat === seat)?.name ?? 'Someone');
  const title =
    winners.length === 0
      ? 'The treasury kept it all'
      : `${winners.join(' and ')} ${winners.length === 1 ? 'wins' : 'win'}!`;
  return (
    <Reveal title={title}>
      <Scoreboard
        title="Gold"
        rows={view.scores.map(({ seat, gold }) => ({ seat, score: inWords(gold) }))}
      />
    </Reveal>
  );
}

const large = { fontSize: '1.3em', overflowWrap: 'anywhere' } as const;
const row = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(5rem, 1fr))',
  gap: '0.35rem',
  listStyle: 'none',
  margin: '0.75rem 0',
  padding: 0,
  textAlign: 'center',
} as const;
const cell = {
  border: '2px solid currentColor',
  borderRadius: '0.25rem',
  padding: '0.35rem 0.15rem',
  lineHeight: 1.25,
} as const;
const won = { ...cell, outline: '4px solid currentColor' } as const;
const lost = { ...cell, opacity: 0.6 } as const;
const slider = {
  width: '100%',
  height: '2.75rem',
  margin: 0,
  accentColor: 'currentColor',
} as const;
const list = { display: 'grid', gap: '0.5rem', margin: '0.75rem 0' } as const;
const choice = {
  display: 'grid',
  gridTemplateColumns: '5fr 4fr 4fr 3fr',
  alignItems: 'center',
  gap: '0.5rem',
  width: '100%',
  textAlign: 'left',
} as const;
const purse = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(18rem, 1fr))',
  gap: '0.1rem 1.5rem',
  listStyle: 'none',
  margin: '0.75rem 0',
  padding: 0,
} as const;
const line = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '0.5rem',
} as const;
const sticky = { position: 'sticky', bottom: '0.5rem', margin: '1rem 0' } as const;

export default defineClient({ Player, Display });
