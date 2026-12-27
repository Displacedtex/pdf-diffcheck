import { useRef } from 'react';
import { SIDES, canStart, readyFiles, type Group, type Side, type Stack, type StackFile } from '../state/stacks';
import type { StacksHandle } from '../state/useStacks';
import { looseGroup } from './dropped';
import { useMessages } from './useMessages';

interface Props {
  piles: StacksHandle;
  /** The pile files are being dragged over. */
  over: Side | null;
  /** Files chosen for one of the piles, taken as those dropped on it. */
  onFiles: (groups: Group<File>[], onto: Side) => void;
}

function FileRow({ file, onRemove }: { file: StackFile<File>; onRemove: () => void }) {
  const t = useMessages();
  return (
    <li data-status={file.status}>
      <span className="stack-file">
        <span className="stack-file-name" title={file.name}>
          {file.name}
        </span>
        {file.status === 'loading' && <span className="stack-file-note">{t.slot.loading}</span>}
        {/* One sheet to a file is what is expected: only more are counted. */}
        {file.status === 'ready' && file.pages.length > 1 && <span className="stack-file-note">{t.slot.pageCount(file.pages.length)}</span>}
        {file.status === 'error' && (
          <span className="stack-file-error">
            {t.openFailure[file.reason]}
            <br />
            {t.stacks.leftOut}
          </span>
        )}
      </span>
      <button type="button" className="stack-remove" onClick={onRemove} aria-label={`${t.slot.remove}: ${file.name}`} title={t.slot.remove}>
        ×
      </button>
    </li>
  );
}

function StackCard(props: { side: Side; stack: Stack<File>; over: boolean; onFiles: (files: File[]) => void; onRemove: (id: number) => void; onEmpty: () => void }) {
  const { side, stack } = props;
  const t = useMessages();
  const picker = useRef<HTMLInputElement>(null);
  const ready = readyFiles(stack);
  const none = stack.files.length === 0;
  return (
    // What is dropped on it goes on this pile (see App).
    <section className="stack" data-stack={side} data-over={props.over} data-empty={none} aria-label={t.slot[side]}>
      <header className="stack-head">
        <span className="slot-label">{t.slot[side]}</span>
        {stack.folder !== null && (
          <span className="stack-folder" title={stack.folder}>
            {stack.folder}
          </span>
        )}
        {!none && (
          <>
            <span className="stack-count">{t.stacks.count(ready.length, ready.reduce((sum, { pages }) => sum + pages.length, 0))}</span>
            <button type="button" className="stack-remove" onClick={props.onEmpty} aria-label={`${t.slot[side]}: ${t.stacks.removeAll}`} title={t.stacks.removeAll}>
              ×
            </button>
          </>
        )}
      </header>
      {none ? (
        <p className="stack-prompt">
          {t.stacks.prompt(side)}
          <small>{t.stacks.promptHint}</small>
        </p>
      ) : (
        <ul className="stack-files">
          {stack.files.map((file) => (
            <FileRow key={file.id} file={file} onRemove={() => props.onRemove(file.id)} />
          ))}
        </ul>
      )}
      <button type="button" className="stack-pick" onClick={() => picker.current?.click()}>
        {none ? t.drop.pick : t.stacks.add}
      </button>
      <input
        ref={picker}
        type="file"
        accept=".pdf,application/pdf,.json,application/json"
        multiple
        hidden
        onChange={(event) => {
          const files = [...(event.currentTarget.files ?? [])];
          event.currentTarget.value = '';
          if (files.length > 0) props.onFiles(files);
        }}
      />
    </section>
  );
}

/** The empty page where each version is several files: a pile for each, and a button to start. */
export function StackPanel({ piles, over, onFiles }: Props) {
  const t = useMessages();
  const { stacks, notice, arranging } = piles;
  const card = (side: Side) => (
    <StackCard
      side={side}
      stack={stacks[side]}
      over={over === side}
      onFiles={(files) => onFiles(looseGroup(files), side)}
      onRemove={piles.remove}
      onEmpty={() => piles.empty(side)}
    />
  );
  return (
    <>
      <div className="stacks">
        {card('old')}
        <button type="button" className="swap" onClick={piles.swap} aria-label={t.slot.swap} title={t.slot.swap} disabled={SIDES.every((side) => stacks[side].files.length === 0)}>
          ⇄
        </button>
        {card('new')}
      </div>
      {notice && (
        // A new element each time, so that it flashes each time.
        <p className="drop-prompt drop-notice" key={notice.times} data-refused role="alert">
          {t.stacks[notice.kind]}
        </p>
      )}
      {arranging ? (
        <p className="stack-progress" role="status">
          {t.stacks.arranging(arranging.done, arranging.total)}
          <progress value={arranging.done} max={arranging.total} />
        </p>
      ) : (
        <button type="button" className="pick-button" disabled={!canStart(stacks)} onClick={piles.start}>
          {t.stacks.start}
        </button>
      )}
    </>
  );
}
