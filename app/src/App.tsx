import { DialogWords } from '@iraven/odin-ui';
import { useTranslation } from 'react-i18next';
import { useState } from 'react';
import { createBrowserRouter, RouterProvider } from 'react-router';

import type { Auth } from './auth/oidc';
import type { Boot } from './boot/publicSettings';
import { AppRoutes } from './router';
import { MemoryContext, type Memory } from './pages/signin/memory';
import { SetupPage } from './pages/Setup';
import { followRouter, numberEntries } from './shell/entries';
import { LeaveProvider } from './shell/leave';
import { SessionProvider } from './shell/session';

export function App({
  boot,
  auth,
  go,
  memory,
}: {
  boot: Boot;
  auth: Auth | undefined;
  go: (url: string) => void;
  memory: Memory;
}) {
  // Before there is an owner there is one page, and no sign-in.
  if (!auth) return <SetupPage brand={boot.brand} />;
  return <Pages boot={boot} auth={auth} go={go} memory={memory} />;
}

/** Only this kind of router can hold a page back while something on it is not saved. */
function Pages({
  boot,
  auth,
  go,
  memory,
}: {
  boot: Boot;
  auth: Auth;
  go: (url: string) => void;
  memory: Memory;
}) {
  const [router] = useState(() => {
    numberEntries();
    const made = createBrowserRouter([
      {
        path: '*',
        element: (
          <SessionProvider auth={auth} boot={boot}>
            <LeaveProvider>
              <MemoryContext value={memory}>
                <AppRoutes go={go} />
              </MemoryContext>
            </LeaveProvider>
          </SessionProvider>
        ),
      },
    ]);
    followRouter(made);
    return made;
  });
  const { t } = useTranslation();
  return (
    <DialogWords
      value={{ text: t('common.typed'), stay: t('common.stay'), leave: t('common.closeUnsaved') }}
    >
      <RouterProvider router={router} />
    </DialogWords>
  );
}
