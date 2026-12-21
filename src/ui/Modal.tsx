import type { ReactNode } from 'react';
import { createContext, useContext, useEffect } from 'react';

export const DialogNavigation = createContext<ReactNode>(null);

interface Props {
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  /** A wider box, for a gel or another drawing. */
  wide?: boolean;
}

export default function Modal({ title, onClose, children, footer, wide = false }: Props) {
  useEffect(() => {
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-100 flex items-center justify-center bg-black/35" onMouseDown={onClose}>
      <div
        role="dialog"
        aria-label={title}
        className={`${wide ? 'w-[min(880px,94vw)]' : 'w-[min(560px,92vw)]'} overflow-hidden rounded-lg border border-black/10 bg-white text-navy shadow-2xl dark:border-white/10 dark:bg-navy-700 dark:text-white`}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <h2 className="border-b border-current/10 px-4 py-3 text-[13px] font-semibold">{title}</h2>
        {useContext(DialogNavigation)}
        <div className="max-h-[60vh] overflow-auto px-4 py-3 text-[12px]">{children}</div>
        <div className="flex justify-end gap-2 border-t border-current/10 px-4 py-3">
          {footer ?? (
            <button className="rounded bg-navy px-3 py-1.5 text-[12px] text-white dark:bg-teal dark:text-navy" onClick={onClose}>
              Close
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export const buttonClass =
  'rounded px-3 py-1.5 text-[12px] border border-current/20 hover:bg-current/10 disabled:opacity-40';
export const primaryButtonClass =
  'rounded px-3 py-1.5 text-[12px] bg-navy text-white dark:bg-teal dark:text-navy disabled:opacity-40';
export const inputClass =
  'w-full rounded border border-current/20 bg-transparent px-2 py-1.5 text-[12px] outline-none focus:border-teal';
