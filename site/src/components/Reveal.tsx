import { useEffect, useRef, useState, type ReactNode } from 'react';

import { cn } from '../lib/ui';

interface RevealProps {
  children: ReactNode;
  className?: string;
}

/** Fades a section in once when it enters the viewport. Inert under reduced motion. */
export function Reveal({ children, className }: RevealProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setShown(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setShown(true);
          io.disconnect();
        }
      },
      { threshold: 0.12 }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    <div ref={ref} className={cn('reveal', shown && 'reveal-shown', className)}>
      {children}
    </div>
  );
}
