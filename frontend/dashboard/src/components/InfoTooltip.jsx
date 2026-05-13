import { Info } from 'lucide-react';

export default function InfoTooltip({ text }) {
  return (
    <span className="relative inline-flex group ml-1 align-middle">
      <Info size={13} className="cursor-help opacity-40 hover:opacity-70 transition-opacity"
        style={{ color: 'var(--text-tertiary)' }} />
      <span
        className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 w-56 px-3 py-2 rounded-lg text-[11px] leading-relaxed opacity-0 group-hover:opacity-100 pointer-events-none transition-opacity z-50 shadow-lg"
        style={{
          background: 'var(--bg-base)',
          color: 'var(--text-secondary)',
          border: '1px solid var(--border-subtle)',
        }}
      >
        {text}
        <span
          className="absolute top-full left-1/2 -translate-x-1/2 -mt-px"
          style={{
            width: 0,
            height: 0,
            borderLeft: '5px solid transparent',
            borderRight: '5px solid transparent',
            borderTop: '5px solid var(--border-subtle)',
          }}
        />
      </span>
    </span>
  );
}
