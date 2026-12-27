// Starts the portal in a test, as main.tsx does, and takes it away afterwards.
import { configure } from '@testing-library/react';
import type { Root } from 'react-dom/client';
import { HttpResponse } from 'msw';
import { afterAll, afterEach, beforeAll, beforeEach, vi } from 'vitest';

import { start } from '../boot/start';
import { fake } from './fake';

export function portal() {
  const odin = fake();
  const went: string[] = [];
  let root: Root | undefined;
  let element: HTMLElement | undefined;
  let browser: string[] = ['en-GB'];

  const close = () => {
    root?.unmount();
    element?.remove();
    root = element = undefined;
  };

  beforeAll(() => {
    odin.server.listen({ onUnhandledFrame: 'error' });
    configure({ asyncUtilTimeout: 4000 });
    // The portal is started as in a browser, outside act: effects run without it.
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: false });
    // jsdom has no layout; Radix asks for these.
    globalThis.ResizeObserver ??= class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
    Element.prototype.scrollIntoView ??= () => {};
  });
  beforeEach(() => {
    odin.reset();
    went.length = 0;
    browser = ['en-GB'];
    window.localStorage.clear();
    window.sessionStorage.clear();
    vi.spyOn(navigator, 'languages', 'get').mockImplementation(() => browser);
  });
  afterEach(() => {
    close();
    vi.restoreAllMocks();
    document.documentElement.removeAttribute('data-theme');
    document.documentElement.lang = 'en';
    document.title = '';
  });
  afterAll(() => odin.server.close());

  return {
    ...odin,
    went,
    close,
    setBrowser: (languages: string[]) => (browser = languages),
    settings: (body: Record<string, unknown>) => {
      odin.answers.portal = () => HttpResponse.json(body);
    },
    element: () => element,
    open: (path: string) => {
      close();
      window.history.replaceState(null, '', path);
      element = document.body.appendChild(document.createElement('div'));
      return start(element, { go: (url) => went.push(url), leave: (url) => went.push(url) }).then(
        (made) => (root = made),
      );
    },
  };
}
