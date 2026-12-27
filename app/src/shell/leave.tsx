// What a page holds that is not saved. While there is something, every way out asks once: a link,
// "back", signing out and closing the tab. A session that ends does not take the page away.
import { Button, Dialog } from '@iraven/odin-ui';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useTranslation } from 'react-i18next';
import { useBlocker } from 'react-router';

interface Leave {
  /** What would be lost, in words; nothing when all is saved. */
  words: string | undefined;
  /** Without an id and without words: nothing is held by anybody any more. */
  hold: (words: string | undefined, id?: string) => void;
  /**
   * Does it, after the question when something is not saved. With an id only what that holder holds
   * counts, and only that is given up.
   */
  ask: (go: () => void, id?: string) => void;
}

const LeaveContext = createContext<Leave | null>(null);

function useLeave(): Leave {
  const value = useContext(LeaveContext);
  if (!value) throw new Error('Nothing here asks before the page is left.');
  return value;
}

export const useAsk = () => useLeave().ask;

/** Says what is not saved. The answer ends the hold at once, before the page moves on by itself. */
export function useUnsaved(words: string | undefined): () => void {
  const { hold } = useLeave();
  // Every holder has its own: a form that holds nothing takes nothing from another.
  const id = useId();
  useEffect(() => {
    hold(words, id);
    return () => hold(undefined, id);
  }, [hold, words, id]);
  return useCallback(() => hold(undefined, id), [hold, id]);
}

/**
 * For a form with a "Cancel" of its own: says what it holds, and gives the way to call it off, which
 * asks about this form only.
 */
export function useCancel(words: string | undefined): (go: () => void) => void {
  const { hold, ask } = useLeave();
  const id = useId();
  useEffect(() => {
    hold(words, id);
    return () => hold(undefined, id);
  }, [hold, words, id]);
  return useCallback((go: () => void) => ask(go, id), [ask, id]);
}

export function LeaveProvider({ children }: { children: ReactNode }) {
  const [words, setWords] = useState<string>();
  const held = useRef<string>(undefined);
  const [waiting, setWaiting] = useState<{ go: () => void; id: string | undefined }>();
  const holders = useRef(new Map<string, string>());
  const hold = useCallback((words: string | undefined, id?: string) => {
    if (id === undefined) holders.current.clear();
    else if (words === undefined) holders.current.delete(id);
    else holders.current.set(id, words);
    const next = holders.current.values().next().value;
    held.current = next;
    setWords(next);
    // A question about what is saved meanwhile is over; it does not come back for the next text.
    if (next === undefined) setWaiting(undefined);
  }, []);
  const ask = useCallback((go: () => void, id?: string) => {
    const mine = id === undefined ? held.current : holders.current.get(id);
    if (mine === undefined) go();
    else setWaiting({ go, id });
  }, []);
  const value = useMemo(() => ({ words, hold, ask }), [words, hold, ask]);
  return (
    <LeaveContext value={value}>
      {children}
      {words !== undefined && <Guard held={held} />}
      {waiting && words !== undefined && (
        <Question
          words={words}
          onStay={() => setWaiting(undefined)}
          onGo={() => {
            setWaiting(undefined);
            hold(undefined, waiting.id);
            waiting.go();
          }}
        />
      )}
    </LeaveContext>
  );
}

function Guard({ held }: { held: React.RefObject<string | undefined> }) {
  const blocker = useBlocker(({ currentLocation: here, nextLocation: next }) => {
    // Another # of the same page takes nothing away.
    const same = here.pathname === next.pathname && here.search === next.search;
    if (same && JSON.stringify(here.state) === JSON.stringify(next.state)) return false;
    return held.current !== undefined;
  });
  useEffect(() => {
    const closing = (event: BeforeUnloadEvent) => {
      if (held.current !== undefined) event.preventDefault();
    };
    window.addEventListener('beforeunload', closing);
    return () => window.removeEventListener('beforeunload', closing);
  }, [held]);
  if (blocker.state !== 'blocked') return null;
  return (
    <Question
      words={held.current ?? ''}
      onStay={() => blocker.reset()}
      onGo={() => {
        held.current = undefined;
        blocker.proceed();
      }}
    />
  );
}

function Question({
  words,
  onStay,
  onGo,
}: {
  words: string;
  onStay: () => void;
  onGo: () => void;
}) {
  const { t } = useTranslation();
  return (
    <Dialog
      open
      onOpenChange={onStay}
      title={t('safe.leave.title')}
      description={words}
      labels={{ close: t('common.close') }}
      footer={
        <>
          <Button onClick={onStay}>{t('safe.leave.stay')}</Button>
          <Button variant="danger" onClick={onGo}>
            {t('safe.leave.go')}
          </Button>
        </>
      }
    />
  );
}

/** Whether the page has to stay although nobody is signed in any more. */
export const useStays = () => useLeave().words !== undefined;

/** Said above a page that stays after its session ended. */
export function SignedOutHere() {
  const { t } = useTranslation();
  const { hold, ask } = useLeave();
  return (
    <section
      role="alert"
      className="flex min-w-0 flex-col items-start gap-2 rounded-card bg-warning-subtle p-4"
    >
      <p className="font-semibold">{t('safe.leave.signedOut')}</p>
      <p>{t('safe.leave.signedOutText')}</p>
      {/* With nothing held any more the page does what every page does for nobody: it asks who. */}
      <Button onClick={() => ask(() => hold(undefined))}>{t('safe.leave.signIn')}</Button>
    </section>
  );
}
