// How the account pages are set: a page, its groups with one card each, and in a card either lines of
// things or a form. Everything begins at one edge.
import { Card, EmptyState, type EmptyStateProps } from '@iraven/odin-ui';
import { useId, type ReactNode } from 'react';

/** A page: its title, one line that says what it is, and its groups. `narrow` is for forms alone. */
export function Sheet({
  title,
  text,
  narrow = false,
  children,
}: {
  title: string;
  text: string;
  narrow?: boolean;
  children: ReactNode;
}) {
  return (
    <div className={`flex min-w-0 flex-col gap-6 ${narrow ? 'max-w-(--width-read)' : ''}`}>
      <div className="flex min-w-0 flex-col gap-1 wrap-anywhere">
        <h1 className="font-display text-page font-bold">{title}</h1>
        <p className="text-text-muted">{text}</p>
      </div>
      {children}
    </div>
  );
}

/** What belongs together: a heading and one card. With an `id` it can be jumped to. */
export function Group({
  id,
  title,
  children,
}: {
  id?: string;
  title: string;
  children: ReactNode;
}) {
  const own = useId();
  return (
    <section
      id={id}
      tabIndex={id ? -1 : undefined}
      aria-labelledby={own}
      className="flex min-w-0 flex-col gap-3 outline-none"
    >
      <h2 id={own} className="font-display text-dialog font-bold wrap-anywhere">
        {title}
      </h2>
      <Sheeted>{children}</Sheeted>
    </section>
  );
}

/** The card itself: its parts reach its edges and bring their own space. */
export function Sheeted({ children }: { children: ReactNode }) {
  return <Card className="gap-0! p-0!">{children}</Card>;
}

/** An empty card, as high as its words, which begin where the others in a card do. */
export function Nothing(props: EmptyStateProps) {
  return (
    <div className="[&>div]:min-h-0! [&>div]:px-4!">
      <EmptyState {...props} />
    </div>
  );
}

/** A part of a card that is no list, under a hairline when something stands over it. */
export function Inside({ children }: { children: ReactNode }) {
  return (
    <div
      className={`flex min-w-0 flex-col items-start gap-3 border-t border-border p-4 first:border-t-0 ${fieldsClass}`}
    >
      {children}
    </div>
  );
}

/** The fields of a form are of one width; on a phone that is the width of the card. */
export const fieldsClass =
  '[&_[data-ui=field]]:w-full md:[&_[data-ui=field]]:max-w-(--width-field)';
export const formClass = `flex w-full min-w-0 flex-col items-start gap-3 ${fieldsClass}`;

export function Lines({ label, children }: { label?: string; children: ReactNode }) {
  return (
    <ul aria-label={label} className="flex w-full min-w-0 flex-col divide-y divide-border">
      {children}
    </ul>
  );
}

/** One thing of the account: an icon, its name, one line of facts and at most one button. */
export function Line({
  icon,
  title,
  detail,
  children,
  below,
}: {
  icon?: ReactNode;
  title: ReactNode;
  detail?: ReactNode;
  children?: ReactNode;
  /** What was opened from the line: a form, a refusal. */
  below?: ReactNode;
}) {
  return (
    <li className="flex w-full min-w-0 flex-wrap items-center gap-3 px-4 py-3">
      {icon && (
        <span aria-hidden className="shrink-0 text-text-3 [&_svg]:size-(--size-icon)">
          {icon}
        </span>
      )}
      <div className="min-w-0 flex-1">
        <p className="font-semibold wrap-anywhere">{title}</p>
        {detail && <div className="wrap-anywhere text-text-muted">{detail}</div>}
      </div>
      {children && <div className="shrink-0">{children}</div>}
      {below && (
        <div className="flex w-full min-w-0 flex-col items-start gap-3 py-2 empty:hidden">
          {below}
        </div>
      )}
    </li>
  );
}

const bar = 'h-3 rounded-badge bg-border';
/** The shape of lines that are on their way. */
export function LinesToCome({ label, count = 2 }: { label: string; count?: number }) {
  return (
    <div role="status" className="animate-wait divide-y divide-border">
      <span className="sr-only">{label}</span>
      {Array.from({ length: count }, (_, k) => (
        <div key={k} aria-hidden className="flex items-center gap-3 px-4 py-4">
          <span className="size-(--size-icon) shrink-0 rounded-badge bg-border" />
          <span className="flex flex-1 flex-col gap-2">
            <span className={`w-1/3 ${bar}`} />
            <span className={`w-1/2 ${bar}`} />
          </span>
        </div>
      ))}
    </div>
  );
}

/** The shape of a page that is on its way: two groups. */
export function GroupsToCome({ label }: { label: string }) {
  return (
    <div role="status" className="flex animate-wait flex-col gap-6">
      <span className="sr-only">{label}</span>
      {[3, 2].map((count) => (
        <div key={count} aria-hidden className="flex flex-col gap-3">
          <span className="h-5 w-1/4 rounded-badge bg-border" />
          <Sheeted>
            {Array.from({ length: count }, (_, k) => (
              <div
                key={k}
                className="flex flex-col gap-2 border-t border-border p-4 first:border-t-0"
              >
                <span className={`w-1/3 ${bar}`} />
                <span className={`w-1/2 ${bar}`} />
              </div>
            ))}
          </Sheeted>
        </div>
      ))}
    </div>
  );
}
