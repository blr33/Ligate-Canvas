import { useEffect, useRef, useState } from 'react';
import type { Menu } from './commands';
import { formatShortcut } from './commands';

export default function MenuBar({ menus }: { menus: Menu[] }) {
  const [open, setOpen] = useState<string | null>(null);
  const bar = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!bar.current?.contains(e.target as Node)) setOpen(null);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(null);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);

  return (
    <div ref={bar} className="relative flex items-center gap-0.5 px-2" role="menubar">
      {menus.map((menu) => (
        <div key={menu.title} className="relative">
          <button
            role="menuitem"
            aria-haspopup="menu"
            aria-expanded={open === menu.title}
            className={[
              'rounded px-2.5 py-1 text-[12px]',
              open === menu.title ? 'bg-white/15' : 'hover:bg-white/10',
            ].join(' ')}
            onClick={() => setOpen(open === menu.title ? null : menu.title)}
            onMouseEnter={() => open && setOpen(menu.title)}
          >
            {menu.title}
          </button>

          {open === menu.title && (
            <div
              role="menu"
              className="absolute top-full left-0 z-50 mt-1 min-w-62 rounded-md border border-black/10 bg-white py-1 text-[12px] text-navy shadow-xl dark:border-white/10 dark:bg-navy-700 dark:text-white"
            >
              {menu.items.map((item) => {
                const disabled = item.run === undefined || item.enabled === false;
                return (
                  <div key={item.id}>
                    {item.separatorBefore && <div className="my-1 h-px bg-current/10" />}
                    <button
                      role="menuitem"
                      disabled={disabled}
                      title={item.run === undefined ? 'Not built yet' : undefined}
                      className={[
                        'flex w-full items-center justify-between gap-6 px-3 py-1.5 text-left',
                        disabled ? 'cursor-default opacity-35' : 'hover:bg-teal/20',
                      ].join(' ')}
                      onClick={() => {
                        if (disabled) return;
                        item.run?.();
                        setOpen(null);
                      }}
                    >
                      <span className="flex items-center gap-1.5">
                        <span className="w-3 shrink-0 text-teal">{item.checked ? '\u2713' : ''}</span>
                        {item.label}
                      </span>
                      {item.shortcut && (
                        <span className="opacity-45">{formatShortcut(item.shortcut)}</span>
                      )}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
