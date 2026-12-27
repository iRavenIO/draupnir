// The small icon of the browser, the touch icon and the manifest. The page comes with Odin's
// (index.html); a customer who has a logo gets it in their place, and no manifest, because Odin's would
// name Odin on the screen of a phone.
import type { Brand } from './publicSettings';

function link(rel: string, href: string, media?: string) {
  const made = document.createElement('link');
  Object.assign(made, { rel, href, ...(media ? { media } : {}) });
  document.head.append(made);
}

export function showMarks({ name, logo, logoDark }: Brand) {
  if (!logo) return;
  for (const one of document.head.querySelectorAll(
    'link[rel="icon"], link[rel="apple-touch-icon"], link[rel="manifest"]',
  )) {
    one.remove();
  }
  if (logoDark && logoDark !== logo) {
    link('icon', logo, '(prefers-color-scheme: light)');
    link('icon', logoDark, '(prefers-color-scheme: dark)');
  } else link('icon', logo);
  link('apple-touch-icon', logo);
  if (!name) return;
  const meta = document.createElement('meta');
  meta.name = 'apple-mobile-web-app-title';
  meta.content = name;
  document.head.append(meta);
}

/**
 * Whether the logo is a word and not a mark, which is drawn lower: the public answer does not say how large
 * it is. It answers when the logo has loaded or is known to be missing, which may be never.
 */
export async function logoSize({ logo, logoDark }: Brand): Promise<boolean> {
  const sizes = [logo, logoDark].map(async (src) => {
    if (!src) return 0;
    const image = new Image();
    image.src = src;
    await image.decode?.().catch(() => undefined);
    return image.naturalWidth / (image.naturalHeight || 1);
  });
  return (await Promise.all(sizes)).some((ratio) => ratio > 2);
}
