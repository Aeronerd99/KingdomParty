import { useGame, useSecondsLeft, useStep } from '@kingdom-party/sdk/client';
import { useEffect, useEffectEvent, useId, useLayoutEffect, useState, type ReactNode } from 'react';

export interface ButtonProps {
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  /** "main" for the one obvious action, "danger" for one that is hard to undo. */
  look?: 'main' | 'plain' | 'danger';
  type?: 'button' | 'submit';
}
export function Button({ look = 'plain', type = 'button', ...props }: ButtonProps) {
  return <button type={type} className={`kp-button kp-${look}`} {...props} />;
}

/** What a character is doing. */
export type Pose = 'idle' | 'cheer' | 'sad' | 'act' | 'out';

export interface SpriteProps {
  /** The address of a sheet of seven 64 by 64 frames: idle, idle, cheer, cheer, sad, act, out. */
  sheet: string;
  pose?: Pose;
}
/** A figure from a game's own assets, moving like the players' characters. */
export function Sprite({ sheet, pose = 'idle' }: SpriteProps) {
  return (
    <span
      className={`kp-sprite kp-full kp-${pose}`}
      style={{ backgroundColor: 'transparent', backgroundImage: `url("${sheet}")` }}
      aria-hidden="true"
    />
  );
}

/** Without a picture, a character is a square with an initial. */
function CharacterSprite({
  character,
  pose = 'idle',
  crowned = false,
}: {
  character: string;
  pose?: Pose;
  crowned?: boolean | undefined;
}) {
  const crown = crowned ? ' kp-crowned' : '';
  return (
    <span className={`kp-sprite kp-sprite-${character} kp-${pose}${crown}`} aria-hidden="true">
      {character.charAt(0).toUpperCase()}
    </span>
  );
}

interface Person {
  name: string;
  character: string;
  /** Wears the gold crown. Outside a game, whoever has the most party points does. */
  crowned?: boolean;
}
/** A character's face and their name, to use in a line of text, a list or a button. */
export function Character({ player, faded = false }: { player: Person; faded?: boolean }) {
  return (
    <span className={faded ? 'kp-character kp-faded' : 'kp-character'}>
      <CharacterSprite character={player.character} crowned={player.crowned} />
      <span className="kp-name">{player.name}</span>
    </span>
  );
}

export interface LineupProps {
  /** Read aloud by screen readers. */
  label: string;
  people: readonly (Person & {
    seat: string;
    pose?: Pose;
    /** A few words under the name. Say here what the pose means. */
    note?: ReactNode;
    faded?: boolean;
  })[];
}
/** Everyone standing side by side. On a display they stand in the scene itself. */
export function Lineup({ label, people }: LineupProps) {
  return (
    <ul className="kp-lineup" aria-label={label}>
      {people.map(({ seat, name, character, crowned, pose = 'idle', note, faded = false }) => (
        <li key={seat} className={faded ? 'kp-faded' : ''}>
          <CharacterSprite character={character} pose={pose} crowned={crowned} />
          <span className="kp-plate">
            <span className="kp-name">{name}</span>
            {note && <small>{note}</small>}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** The scenes now on the page. The newest is shown, and leaving it brings back the one before. */
const scenes: { name: string }[] = [];
const showScene = () => {
  const { dataset } = document.documentElement;
  const top = scenes.at(-1);
  if (top) dataset.scene = top.name;
  else delete dataset.scene;
};
/** Changes the background to an environment from the theme reference. Draws nothing itself. */
export function Scene({ name }: { name: string }) {
  useLayoutEffect(() => {
    const scene = { name };
    scenes.push(scene);
    showScene();
    return () => {
      scenes.splice(scenes.indexOf(scene), 1);
      showScene();
    };
  }, [name]);
  return null;
}

/** A player in the current game, by seat. */
export function PlayerName({ seat }: { seat: string }) {
  const player = useGame().players.find((each) => each.seat === seat);
  return <Character player={player ?? { name: 'Someone', character: '?' }} />;
}

/** The question or instruction for this step. */
export function Prompt({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <header className="kp-prompt">
      <h2>{title}</h2>
      {children}
    </header>
  );
}

interface ChoiceListProps<Value> {
  label: string;
  choices: { value: Value; content: ReactNode }[];
  chosen: Value | null | undefined;
  onChoose: (value: Value) => void;
  disabled: boolean;
  compact?: boolean;
}
function ChoiceList<Value extends string | number>(props: ChoiceListProps<Value>) {
  const { label, choices, chosen, onChoose, disabled, compact = false } = props;
  return (
    <div
      className={compact ? 'kp-choices kp-compact' : 'kp-choices'}
      role="group"
      aria-label={label}
    >
      {choices.map(({ value, content }) => (
        <button
          key={value}
          type="button"
          className="kp-choice"
          aria-pressed={value === chosen}
          disabled={disabled}
          onClick={() => onChoose(value)}
        >
          {content}
          {value === chosen && <span className="kp-tick"> ✓</span>}
        </button>
      ))}
    </div>
  );
}

export interface ChooseOptionProps<Value extends string | number> {
  options: readonly (Value | { value: Value; label: string })[];
  /** The current choice, which is marked. */
  chosen?: Value | null;
  onChoose: (value: Value) => void;
  disabled?: boolean;
  /** Read aloud by screen readers. */
  label?: string;
  /** Puts a few short options side by side, even on a phone. */
  compact?: boolean;
}
export function ChooseOption<Value extends string | number>({
  options,
  chosen,
  onChoose,
  disabled = false,
  label = 'Options',
  compact = false,
}: ChooseOptionProps<Value>) {
  const choices = options.map((option) =>
    typeof option === 'object'
      ? { value: option.value, content: option.label }
      : { value: option, content: option },
  );
  return <ChoiceList {...{ label, choices, chosen, onChoose, disabled, compact }} />;
}

export interface ChoosePlayerProps {
  /** The seats to offer. */
  seats: readonly string[];
  chosen?: string | null;
  onChoose: (seat: string) => void;
  disabled?: boolean;
  label?: string;
}
export function ChoosePlayer({
  seats,
  chosen,
  onChoose,
  disabled = false,
  label = 'Players',
}: ChoosePlayerProps) {
  const choices = seats.map((seat) => ({ value: seat, content: <PlayerName seat={seat} /> }));
  return <ChoiceList {...{ label, choices, chosen, onChoose, disabled }} />;
}

export interface TextEntryProps {
  label: string;
  onSubmit: (text: string) => void;
  maxLength?: number;
  submitLabel?: string;
  disabled?: boolean;
  /** Sends whatever has been typed when time is about to run out. Only inside a game. */
  submitAtEnd?: boolean;
  /** Empties the box after sending, for sending one thing after another. */
  clearAfter?: boolean;
  /** Takes digits only, and brings up a phone's number pad. */
  digits?: boolean;
}
/**
 * One line of text. Spaces around it are removed, and an empty line cannot be sent.
 * Starts empty again in each step.
 */
export function TextEntry(props: TextEntryProps) {
  return <TextForm key={useStep()} {...props} />;
}
function TextForm({
  label,
  onSubmit,
  maxLength = 200,
  submitLabel = 'Send',
  disabled = false,
  submitAtEnd = false,
  clearAfter = false,
  digits = false,
}: TextEntryProps) {
  const id = useId();
  const [text, setText] = useState('');
  const trimmed = text.trim();
  const submit = () => {
    if (!trimmed || disabled) return;
    onSubmit(trimmed);
    if (clearAfter) setText('');
  };
  return (
    <form
      className="kp-entry"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      {submitAtEnd && <AtTheEnd act={submit} />}
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        value={text}
        maxLength={maxLength}
        autoComplete="off"
        inputMode={digits ? 'numeric' : 'text'}
        disabled={disabled}
        onChange={({ target }) => setText(digits ? target.value.replace(/\D/g, '') : target.value)}
      />
      <Button type="submit" look="main" disabled={disabled || !trimmed}>
        {submitLabel}
      </Button>
    </form>
  );
}

/** Acts once in the last second of the timer. Apart, because a text entry also works outside a game. */
function AtTheEnd({ act }: { act: () => void }) {
  const { paused } = useGame();
  const seconds = useSecondsLeft();
  const ending = seconds !== null && seconds <= 1 && !paused;
  const actNow = useEffectEvent(act);
  useEffect(() => {
    if (ending) actNow();
  }, [ending]);
  return null;
}

export interface VoteProps extends Omit<ChoosePlayerProps, 'onChoose'> {
  /** Receives a seat, or null for a skipped vote. */
  onVote: (seat: string | null) => void;
  /** Offers a "nobody" choice. */
  allowSkip?: boolean;
  skipLabel?: string;
  /** Whether this player has chosen to skip. */
  skipped?: boolean;
  /** Shows how many have voted, never who. */
  progress?: { voted: number; total: number };
}
export function Vote({
  onVote,
  allowSkip = false,
  skipLabel = 'Skip',
  skipped = false,
  progress,
  ...choose
}: VoteProps) {
  return (
    <section className="kp-vote">
      <ChoosePlayer label="Vote" {...choose} onChoose={onVote} />
      {allowSkip && (
        <ChooseOption
          label="Skip"
          options={[{ value: 'skip', label: skipLabel }]}
          chosen={skipped ? 'skip' : null}
          disabled={choose.disabled ?? false}
          onChoose={() => onVote(null)}
        />
      )}
      {progress && (
        <p>
          {progress.voted} of {progress.total} have voted
        </p>
      )}
    </section>
  );
}

/** Time left. Shows nothing if the timer is not running. */
export function Countdown({ id }: { id?: string }) {
  const seconds = useSecondsLeft(id);
  const { paused } = useGame();
  const ticking = seconds !== null && seconds > 0 && seconds <= 5 && !paused;
  useEffect(() => {
    // The page plays the sound, on the one device chosen for it.
    if (ticking) window.dispatchEvent(new Event('kp-tick'));
  }, [ticking, seconds]);
  if (seconds === null) return null;
  const clock = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  return (
    <p className={seconds <= 10 ? 'kp-countdown kp-urgent' : 'kp-countdown'} role="timer">
      {clock}
      {paused && ' (paused)'}
    </p>
  );
}

export interface MeterProps {
  label: string;
  value: number;
  max: number;
  /** "danger" for something that should not fill up. */
  look?: 'main' | 'danger';
}
/** How far something has come, as a bar and in numbers. */
export function Meter({ label, value, max, look = 'main' }: MeterProps) {
  return (
    <label className={`kp-meter kp-meter-${look}`}>
      <span>{label}</span>
      <span>
        {value} of {max}
      </span>
      <progress value={value} max={max} />
    </label>
  );
}

export interface PrivateCardProps {
  title: string;
  children: ReactNode;
}
/** Hides a secret until it is tapped, so nobody reads it over a shoulder. Hides again in each step. */
export function PrivateCard(props: PrivateCardProps) {
  return <Card key={useStep()} {...props} />;
}
function Card({ title, children }: PrivateCardProps) {
  const [open, setOpen] = useState(false);
  return (
    <section className="kp-card">
      <h3>{title}</h3>
      {open && <div>{children}</div>}
      <Button onClick={() => setOpen(!open)}>{open ? 'Hide' : 'Tap to look'}</Button>
    </section>
  );
}

/** The storyteller's words. */
export function Narration({ children }: { children: ReactNode }) {
  return <p className="kp-narration">{children}</p>;
}

/** An answer, a role or a vote being shown to everyone. */
export function Reveal({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <section className="kp-reveal" role="status">
      <h2>{title}</h2>
      {children}
    </section>
  );
}

export interface ScoreboardProps {
  /** In the order to show them. */
  rows: { seat: string; score: ReactNode }[];
  title?: string;
}
export function Scoreboard({ rows, title = 'Scores' }: ScoreboardProps) {
  return (
    <table className="kp-scores">
      <caption>{title}</caption>
      <tbody>
        {rows.map(({ seat, score }) => (
          <tr key={seat}>
            <th scope="row">
              <PlayerName seat={seat} />
            </th>
            <td>{score}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
