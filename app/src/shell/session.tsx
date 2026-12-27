// Who is here, and the language that follows from it.
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { api } from '../api/client';
import { isRecord, textOf } from '../api/read';
import type { Auth, AuthState } from '../auth/oidc';
import { choose, LANGUAGE_KEY, loadLanguage, offered } from '../boot/language';
import type { Boot } from '../boot/publicSettings';

interface Session {
  boot: Boot;
  auth: Auth;
  state: AuthState;
  /** False while the profile of a signed-in user is on its way. */
  ready: boolean;
  languages: string[];
  setLanguage: (code: string) => void;
  notSaved: boolean;
  /** What the person calls themselves, when they said; kept current by the profile page. */
  name: string;
  setName: (name: string) => void;
}

const SessionContext = createContext<Session | null>(null);

export function useSession(): Session {
  const value = useContext(SessionContext);
  if (!value) throw new Error('There is no session here.');
  return value;
}

export function SessionProvider({
  auth,
  boot,
  children,
}: {
  auth: Auth;
  boot: Boot;
  children: ReactNode;
}) {
  const state = useSyncExternalStore(auth.subscribe, auth.state);
  // react-i18next gives a new object after each change of language; an effect that depended on it
  // would read the profile again and take the old language back.
  const i18n = useRef(useTranslation().i18n).current;
  const [profileRead, setProfileRead] = useState(false);
  const [notSaved, setNotSaved] = useState(false);
  const [name, setName] = useState('');
  const languages = offered(boot.portal.languages);
  const signedIn = state.status === 'signed_in';

  // While the installation is in setup no page asks who is here: a kept session is left alone.
  useEffect(() => {
    if (boot.state === 'installed') void auth.start();
  }, [auth, boot.state]);

  useEffect(() => {
    if (!signedIn) return;
    const read = async () => {
      try {
        const me = await api<unknown>('GET', '/heimdall/v1/me');
        setName(isRecord(me) ? textOf(me['display_name']) : '');
        const own = isRecord(me) ? textOf(me['locale']) : '';
        if (own) {
          await loadLanguage(
            i18n,
            choose({
              own,
              browser: navigator.languages,
              offered: offered(boot.portal.languages),
              fallback: boot.portal.defaultLanguage,
            }),
          );
        }
      } catch {
        // Without the profile the language stays as it was chosen before sign-in.
      }
      setProfileRead(true);
    };
    void read();
  }, [signedIn, boot, i18n]);

  const setLanguage = (code: string) => {
    setNotSaved(false);
    void loadLanguage(i18n, code);
    if (!signedIn) return window.localStorage.setItem(LANGUAGE_KEY, code);
    api('PATCH', '/heimdall/v1/me', { body: { locale: code } }).catch(() => setNotSaved(true));
  };

  const ready = state.status === 'signed_out' || (signedIn && profileRead);
  return (
    <SessionContext
      value={{ boot, auth, state, ready, languages, setLanguage, notSaved, name, setName }}
    >
      {children}
    </SessionContext>
  );
}
