// The start of /_preview/section: no settings, no brand, no
// session, nothing kept. The router lives in memory, so the address and the history stay.
import { createRoot } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { createMemoryRouter, RouterProvider } from 'react-router';

import { SectionPreview } from '../pages/safe/SectionPreview';
import { LeaveProvider } from '../shell/leave';
import { createI18n, loadLanguage } from './language';

export async function startPreview(element: HTMLElement) {
  const i18n = createI18n();
  await loadLanguage(i18n, 'en');
  const router = createMemoryRouter([
    {
      path: '/',
      element: (
        <LeaveProvider>
          <SectionPreview i18n={i18n} />
        </LeaveProvider>
      ),
    },
  ]);
  const root = createRoot(element);
  root.render(
    <I18nextProvider i18n={i18n}>
      <RouterProvider router={router} />
    </I18nextProvider>,
  );
  return root;
}
