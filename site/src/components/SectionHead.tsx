interface SectionHeadProps {
  eyebrow: string;
  title: string;
}

/** Mono eyebrow + display heading, centered — the rhythm unit of every section. */
export function SectionHead({ eyebrow, title }: SectionHeadProps) {
  return (
    <div className="text-center">
      <p className="text-body font-mono text-xs tracking-[0.2em] uppercase">{eyebrow}</p>
      <h2 className="mt-3 text-3xl font-semibold tracking-[-0.01em] text-balance sm:text-4xl">
        {title}
      </h2>
    </div>
  );
}
