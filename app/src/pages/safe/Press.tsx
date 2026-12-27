// A button that reads as a word of the text around it, for names of files and folders.
import type { ComponentProps } from 'react';

export function Press({ className = '', ...rest }: ComponentProps<'button'>) {
  return (
    <button
      type="button"
      {...rest}
      className={`min-h-control text-start underline wrap-anywhere ${className}`}
    />
  );
}
