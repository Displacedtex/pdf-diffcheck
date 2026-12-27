import { useRef } from 'react';
import { LANGUAGES, LANGUAGE_NAMES, LANGUAGE_TAGS, type Language } from '../i18n';
import { versionName } from './fileText';
import { isOfSeveral, type Resume } from '../state/resume';
import { freeSlots, type Slot, type SlotIndex } from '../state/slots';
import type { Group, Side } from '../state/stacks';
import type { StacksHandle } from '../state/useStacks';
import { GitHubMark } from './GitHubMark';
import { StackPanel } from './StackPanel';
import { looseGroup } from './dropped';
import logo from './logo.png';
import { useMessages } from './useMessages';

interface Props {
  slots: readonly [Slot<{ pages: readonly unknown[] }>, Slot<{ pages: readonly unknown[] }>];
  /** Where each version is several files: their piles, in place of the two slots. */
  piles: StacksHandle | null;
  dragging: boolean;
  /** …and the pile they are dragged over. */
  over: Side | null;
  /** To the piles, with what is in the slots, and back to two empty slots. */
  onSeveral: (several: boolean) => void;
  /** A record of an earlier review that was put in, or why a file put in as one was not taken. */
  resume: Resume | null;
  /** Files chosen in the system's window, taken as dropped ones are. */
  onFiles: (groups: Group<File>[], onto: Side | null) => void;
  onSwap: () => void;
  /** Takes the file of a slot out: the wrong one was put in. */
  onRemove: (slot: SlotIndex) => void;
  language: Language;
  onLanguage: (language: Language) => void;
}

function SlotCard(props: { side: 'old' | 'new'; slot: Props['slots'][number]; onRemove: () => void }) {
  const { side, slot } = props;
  const t = useMessages();
  return (
    <div className="slot" data-status={slot.status}>
      <div className="slot-label">{t.slot[side]}</div>
      {/* What goes in a slot still empty, once the other one has a file. */}
      {slot.status === 'empty' && <div className="slot-meta">{t.slot.empty(side)}</div>}
      {slot.status !== 'empty' && <div className="slot-name">{slot.name}</div>}
      {slot.status === 'loading' && <div className="slot-meta">{t.slot.loading}</div>}
      {slot.status === 'ready' && (
        <div className="slot-meta">{t.slot.pageCount(slot.doc.pages.length)}</div>
      )}
      {slot.status === 'error' && <div className="slot-error">{t.openFailure[slot.reason]}</div>}
      {/* The wrong file: taken out, the slot takes the next one dropped or chosen. */}
      {slot.status !== 'empty' && (
        <button type="button" className="slot-remove" onClick={props.onRemove} aria-label={t.slot.remove} title={t.slot.remove}>
          ×
        </button>
      )}
    </div>
  );
}

export function DropPage({ slots, piles, dragging, over, onSeveral, resume, onFiles, onSwap, onRemove, language, onLanguage }: Props) {
  const t = useMessages();
  const picker = useRef<HTMLInputElement>(null);
  const untouched = slots.every((slot) => slot.status === 'empty');
  const record = resume?.kind === 'record' ? resume.record.files : null;
  /** All the files of the record are on their piles. */
  const allIn =
    record !== null && piles !== null &&
    (['old', 'new'] as const).every((side) => {
      const names = (files: readonly { name: string }[]) => files.map(({ name }) => name).sort().join('\n');
      return names(record[side].parts ?? [record[side]]) === names(piles.stacks[side].files);
    });
  return (
    <main className="drop-page" data-dragging={dragging && piles === null}>
      <div className="language" role="group" aria-label={t.language.label}>
        {LANGUAGES.map((value) => (
          <button
            key={value}
            type="button"
            lang={LANGUAGE_TAGS[value]}
            aria-pressed={value === language}
            onClick={() => onLanguage(value)}
          >
            {LANGUAGE_NAMES[value]}
          </button>
        ))}
      </div>
      {/* The owner's drawing: somebody holding two sheets against each other. Said by the sentence under it, so no text of its own. */}
      <img className="drop-logo" src={logo} alt="" width={96} height={96} />
      {piles ? (
        <StackPanel piles={piles} over={over} onFiles={onFiles} />
      ) : untouched ? (
        <p className="drop-prompt">{t.drop.prompt}</p>
      ) : (
        <div className="slots">
          <SlotCard side="old" slot={slots[0]} onRemove={() => onRemove(0)} />
          <button type="button" className="swap" onClick={onSwap} aria-label={t.slot.swap}>
            ⇄
          </button>
          <SlotCard side="new" slot={slots[1]} onRemove={() => onRemove(1)} />
        </div>
      )}
      {/* A record of an earlier review: what to put in with it, or why it was not taken. */}
      {resume?.kind === 'record' && (
        <p className="drop-record" role="status">
          {allIn ? t.resume.allIn(resume.name) : (isOfSeveral(resume.record) ? t.resume.waitingSeveral : t.resume.waiting)(resume.name, versionName(record!.old, t), versionName(record!.new, t))}
          {/* The files will be compared as they were then, whatever they look like: said, or it would pass unseen. */}
          {resume.switched && (
            <>
              <br />
              {t.resume.switchedTo(t.mode.options[resume.record.mode].short)}
            </>
          )}
        </p>
      )}
      {resume && resume.kind !== 'record' && (
        <p className="drop-prompt drop-notice" data-refused role="alert">
          {resume.kind === 'several' ? t.resume.several : t.resume.notRecord(resume.name)}
        </p>
      )}
      {/* Not everyone can drag, or knows to: the system's own window does the same. */}
      {!piles && (
        <button type="button" className="pick-button" disabled={freeSlots({ slots }) === 0} onClick={() => picker.current?.click()}>
          {t.drop.pick}
        </button>
      )}
      <input
        ref={picker}
        type="file"
        accept=".pdf,application/pdf,.json,application/json"
        multiple
        hidden
        onChange={(event) => {
          const files = [...(event.currentTarget.files ?? [])];
          // The same file can be chosen again, after it failed to open.
          event.currentTarget.value = '';
          if (files.length > 0) onFiles(looseGroup(files), null);
        }}
      />
      {/* A sheet to a file is how many offices keep theirs: for them, and out of the way of the rest. */}
      <button type="button" className="drop-several" onClick={() => onSeveral(piles === null)}>
        {piles ? t.stacks.leave : t.stacks.enter}
      </button>
      {/* Nobody is asked what kind of file this is: who decides, what a document is not compared for, and that it can be changed. */}
      <p className="drop-kinds">
        {t.drop.kinds}
        <br />
        {t.drop.kindsNote}
      </p>
      {/* A record from last time goes in the same way: said here, or few find it. */}
      {resume?.kind !== 'record' && <p className="drop-resume">{t.drop.resumeHint}</p>}
      <p className="drop-privacy">{t.drop.privacy}</p>
      {/* In a tab of its own: a file already put in would be gone with this page. */}
      <a className="repository" href={__REPOSITORY__} target="_blank" rel="noreferrer" aria-label={t.drop.repository} title={t.drop.repository}>
        <GitHubMark />
      </a>
    </main>
  );
}
