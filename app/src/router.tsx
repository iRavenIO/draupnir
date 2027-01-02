// The one table of the pages. A part that is switched off is not in it, so its address is unknown.
import { Button } from '@iraven/odin-ui';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, Route, Routes, useLocation } from 'react-router';

import type { Part, Portal } from './boot/publicSettings';
import { Access } from './pages/access/Access';
import { Keys } from './pages/account/Keys';
import { Profile } from './pages/account/Profile';
import { Security } from './pages/account/Security';
import { Home as HomePage } from './pages/Home';
import { NotFound } from './pages/Placeholder';
import { SafePage } from './pages/SafePage';
import { SetupPage } from './pages/Setup';
import { Consent } from './pages/signin/Consent';
import { ErrorPage } from './pages/signin/ErrorPage';
import { Forgot } from './pages/signin/Forgot';
import { NewPassword } from './pages/signin/NewPassword';
import { Register } from './pages/signin/Register';
import { Reset } from './pages/signin/Reset';
import { Loading, Page as SignInPage, Stated } from './pages/signin/shared';
import { SecondFactor } from './pages/signin/SecondFactor';
import { SignedOut } from './pages/signin/SignedOut';
import { SignIn } from './pages/signin/SignIn';
import { Verify } from './pages/signin/Verify';
import { Usage } from './pages/usage/Usage';
import { Welcome } from './pages/Welcome';
import { SignedOutHere, useStays } from './shell/leave';
import { useSession } from './shell/session';
import { Shell } from './shell/Shell';
import { SignInShell } from './shell/SignInShell';

export interface Page {
  path: string;
  title: string;
  /** A page of signing in: no session, no navigation. */
  signIn?: true;
  part?: Part;
}

const signIn = (path: string, name: string): Page => ({
  path,
  title: `page.${name}`,
  signIn: true,
});

export const pages: Page[] = [
  signIn('/signin', 'signin'),
  signIn('/signin/second', 'second'),
  signIn('/signin/new-password', 'newPassword'),
  signIn('/register', 'register'),
  signIn('/verify', 'verify'),
  signIn('/forgot', 'forgot'),
  signIn('/reset', 'reset'),
  signIn('/consent', 'consent'),
  signIn('/signed-out', 'signedOut'),
  signIn('/error', 'error'),
  { path: '/account', title: 'nav.profile' },
  { path: '/account/profile', title: 'nav.profile' },
  { path: '/account/security', title: 'nav.security' },
  { path: '/account/sessions', title: 'nav.sessions' },
  { path: '/account/keys', title: 'nav.keys', part: 'keys' },
  { path: '/account/data', title: 'nav.data' },
  { path: '/usage', title: 'nav.usage', part: 'usage' },
  { path: '/access', title: 'nav.access', part: 'access' },
  { path: '/safe', title: 'nav.safe', part: 'safe' },
  { path: '/safe/:section/:item?', title: 'nav.safe', part: 'safe' },
];

const signInPages: Record<string, React.ReactNode> = {
  '/signin': <SignIn />,
  '/signin/second': <SecondFactor />,
  '/signin/new-password': <NewPassword />,
  '/register': <Register />,
  '/verify': <Verify />,
  '/forgot': <Forgot />,
  '/reset': <Reset />,
  '/consent': <Consent />,
  '/signed-out': <SignedOut />,
  '/error': <ErrorPage />,
};

const signedPages: Record<string, React.ReactNode> = {
  '/account': <Account />,
  '/account/profile': <Profile />,
  '/account/security': <Security />,
  // Devices and the account's own data are parts of Security; the old addresses lead there.
  '/account/sessions': <Navigate replace to="/account/security" />,
  '/account/keys': <Keys />,
  '/account/data': <Navigate replace to="/account/security" />,
  '/usage': <Usage />,
  '/access': <Access />,
  '/safe': <SafePage />,
  '/safe/:section/:item?': <SafePage />,
};

export const present = (portal: Portal) =>
  pages.filter((page) => !page.part || portal.parts[page.part]);

/** Asks for a sign-in, and shows the page to a signed-in user only. */
function Signed({ children }: { children: React.ReactNode }) {
  const { auth, state, ready } = useSession();
  const { t } = useTranslation();
  const { pathname, search, hash } = useLocation();
  // The session ended while something on the page is not saved: the page stays, and says so.
  const stays = useStays() && state.status === 'signed_out';
  useEffect(() => {
    if (state.status === 'signed_out' && !stays) void auth.signIn(pathname + search + hash);
  }, [auth, state.status, stays, pathname, search, hash]);

  if ((state.status === 'signed_in' && ready) || stays) {
    return (
      <Shell>
        {stays && <SignedOutHere />}
        {children}
      </Shell>
    );
  }
  if (state.status === 'loading' && state.error) {
    return (
      <SignInShell>
        <SignInPage title={t('page.error')}>
          <Stated alert words={t('common.signInFailed')}>
            {t('errors.nothingChanged')}
          </Stated>
          <Button variant="primary" onClick={() => void auth.start()}>
            {t('errors.startAgain')}
          </Button>
        </SignInPage>
      </SignInShell>
    );
  }
  return <Unsure />;
}

/** Not yet known who is here: the card, after a moment, so that none is shown and then taken away. */
function Unsure() {
  return (
    <div className="animate-wait">
      <SignInShell>
        <Loading />
      </SignInShell>
    </div>
  );
}

/** The app that the portal stands beside, when the setting "home" names one. */
export const appOf = ({ home }: Portal) => (home.startsWith('https://') ? home : undefined);

function Account() {
  const app = appOf(useSession().boot.portal);
  return app ? <Welcome app={app} /> : <Profile />;
}

function Home({ go }: { go: (url: string) => void }) {
  const outside = appOf(useSession().boot.portal);
  useEffect(() => {
    if (outside) go(outside);
  }, [outside, go]);
  if (outside) return null;
  // The settings "safe" and "account" both mean this page: it leads to either in one press.
  return <HomePage />;
}

function Unknown() {
  const { state } = useSession();
  if (state.status === 'loading' && !state.error) return <Unsure />;
  const signedIn = state.status === 'signed_in';
  const Frame = signedIn ? Shell : SignInShell;
  return (
    <Frame>
      <NotFound onCard={!signedIn} />
    </Frame>
  );
}

export function AppRoutes({ go }: { go: (url: string) => void }) {
  const { boot } = useSession();
  // Until the installation is finished the owner can sign in, and every other page says that it is
  // being set up. The portal starts no sign-in of its own.
  if (boot.state !== 'installed') {
    const setup = <SetupPage brand={boot.brand} />;
    return (
      <Routes>
        {pages
          .filter((page) => page.signIn && page.path !== '/register')
          .map((page) => (
            <Route
              key={page.path}
              path={page.path}
              element={<SignInShell>{signInPages[page.path]}</SignInShell>}
            />
          ))}
        <Route path="*" element={setup} />
      </Routes>
    );
  }
  return (
    <Routes>
      <Route
        path="/"
        element={
          <Signed>
            <Home go={go} />
          </Signed>
        }
      />
      {present(boot.portal).map((page) => {
        const content = signInPages[page.path] ?? signedPages[page.path];
        return (
          <Route
            key={page.path}
            path={page.path}
            element={
              page.signIn ? <SignInShell>{content}</SignInShell> : <Signed>{content}</Signed>
            }
          />
        );
      })}
      <Route path="*" element={<Unknown />} />
    </Routes>
  );
}
