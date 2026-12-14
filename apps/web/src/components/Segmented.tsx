/** pill segmented control (DESIGN.md) — 2D / 3D / Split, Auto / Manual, … */
export function Segmented<T extends string>({
  value,
  onChange,
  options,
  className = '',
  size = 'md',
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string; icon?: React.ReactNode }[];
  className?: string;
  size?: 'sm' | 'md';
}) {
  return (
    <div role="tablist" className={`bg-muted inline-flex rounded-full p-1 ${className}`}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="tab"
          aria-selected={value === o.value}
          onClick={() => onChange(o.value)}
          className={`flex items-center gap-1.5 rounded-full font-medium transition-all [&_svg]:size-3.5 ${
            size === 'sm' ? 'px-2.5 py-0.5 text-xs' : 'px-3.5 py-1.5 text-xs'
          } ${value === o.value ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}
        >
          {o.icon}
          {o.label}
        </button>
      ))}
    </div>
  );
}
