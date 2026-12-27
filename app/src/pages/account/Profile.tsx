import { Button, Field, Input, Select } from '@iraven/odin-ui';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { api } from '../../api/client';
import { languageName } from '../../shell/controls';
import { useSession } from '../../shell/session';
import { Done, Stated, submit, useSend } from '../signin/shared';
import { useUnsaved } from '../../shell/leave';
import { Loaded, ME, Problem, readMe, Refused, useDraft, useLoad } from './common';
import type { Me } from './common';
import { formClass, Group, Inside, Sheet } from './Line';

export function Profile() {
  const { t } = useTranslation();
  const load = useLoad(ME, readMe);
  const { notSaved } = useSession();
  return (
    <Sheet narrow title={t('nav.profile')} text={t('account.about.profile')}>
      {notSaved && !load.data && <Stated alert words={t('common.languageNotSaved')} />}
      <Loaded page load={load}>
        {(me) => <Forms me={me} reload={load.reload} />}
      </Loaded>
    </Sheet>
  );
}

function Forms({ me, reload }: { me: Me; reload: () => Promise<void> }) {
  const { t, i18n } = useTranslation();
  const { languages, setLanguage, setName, notSaved } = useSession();
  const draft = useDraft('profile');
  const name = useSend();
  const address = useSend();
  const password = useRef<HTMLInputElement>(null);
  const [saved, setSaved] = useState(false);
  const [mailed, setMailed] = useState(false);
  const typed = draft.fields['name'] ?? me.name;
  const email = draft.fields['email'] ?? '';
  useUnsaved(typed.trim() !== me.name || email ? t('safe.section.leave') : undefined);

  const rename = () => {
    setSaved(false);
    void name.send(async () => {
      await api('PATCH', ME, { body: { display_name: typed.trim() } });
      setName(typed.trim());
      await reload();
      setSaved(true);
    });
  };
  const move = () => {
    setMailed(false);
    if (!email.trim()) return;
    void address.send(async () => {
      const secret = password.current?.value;
      try {
        await api('POST', `${ME}/email`, {
          body: { email: email.trim(), ...(secret ? { password: secret } : {}) },
        });
        draft.clear();
        setMailed(true);
      } finally {
        if (password.current) password.current.value = '';
      }
    });
  };

  return (
    <>
      <Group title={t('account.profile.you')}>
        <Inside>
          <form className={formClass} onSubmit={submit(rename)}>
            <Field label={t('account.profile.name')}>
              <Input value={typed} onChange={(event) => draft.set('name', event.target.value)} />
            </Field>
            <Button type="submit" variant="primary" loading={name.busy} disabled={name.waiting}>
              {t('account.save')}
            </Button>
          </form>
          {saved && <Done>{t('account.saved')}</Done>}
          <Problem error={name.refusal} />
        </Inside>
        <Inside>
          <Field label={t('common.language')} help={t('account.profile.languageHelp')}>
            <Select
              value={i18n.language}
              options={languages.map((code) => ({ value: code, label: languageName(code) }))}
              onValueChange={setLanguage}
            />
          </Field>
          {notSaved && <Stated alert words={t('common.languageNotSaved')} />}
        </Inside>
      </Group>
      <Group title={t('account.profile.address')}>
        <Inside>
          <div className="wrap-anywhere">
            <p className="text-text-muted">{t('account.profile.now')}</p>
            <p className="font-semibold">
              <bdi>{me.email}</bdi>
            </p>
          </div>
          <form className={formClass} onSubmit={submit(move)}>
            <Field label={t('account.profile.newAddress')}>
              <Input
                type="email"
                autoComplete="email"
                value={email}
                onChange={(event) => draft.set('email', event.target.value)}
              />
            </Field>
            {me.hasPassword && (
              <Field label={t('signin.password')}>
                <Input ref={password} type="password" autoComplete="current-password" />
              </Field>
            )}
            <Button type="submit" loading={address.busy} disabled={address.waiting}>
              {t('account.profile.change')}
            </Button>
          </form>
          {mailed && <Done>{t('account.profile.mailed')}</Done>}
          <Refused error={address.refusal} keep={draft.keep} />
        </Inside>
      </Group>
    </>
  );
}
