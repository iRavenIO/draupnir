// The entries of the browser's history that the router did not make: a # changed by hand, or an address
// that a sign-in put in place. The router numbers its own entries, and it can hold a page back only on
// the way to an entry with a number. So such an entry gets the next number before the router sees it,
// and what the router kept for the page, when it is still the same page.
import { isRecord } from '../api/read';

/** The entry that was shown last. */
let last: { idx: number; usr: unknown; path: string } | undefined;

function look() {
  const state: unknown = window.history.state;
  if (!isRecord(state) || typeof state['idx'] !== 'number') return false;
  last = { idx: state['idx'], usr: state['usr'], path: window.location.pathname };
  return true;
}

function number() {
  if (look() || !last) return;
  const usr = last.path === window.location.pathname ? last.usr : undefined;
  window.history.replaceState({ usr, idx: last.idx + 1 }, '');
  look();
}

/** To be called before the router is made: who listens first hears first. */
export const numberEntries = () => window.addEventListener('popstate', number);

/** The router says each time it has moved. */
export const followRouter = (router: { subscribe: (moved: () => void) => unknown }) => {
  look();
  router.subscribe(look);
};
