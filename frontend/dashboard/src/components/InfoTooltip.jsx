import { Info } from 'lucide-react';
import { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';

export default function InfoTooltip({ text }) {
  const [show, setShow] = useState(false);
  const [pos, setPos] = useState({ x: 0, y: 0 });
  const ref = useRef(null);

  useEffect(() => {
    if (!show || !ref.current) return;
    const rect = ref.current.getBoundingClientRect();
    setPos({
      x: rect.left + rect.width / 2,
      y: rect.top - 8,
    });
  }, [show]);

  return (
    <>
      <span
        ref={ref}
        className="inline-flex ml-1 align-middle"
        onMouseEnter={() => setShow(true)}
        onMouseLeave={() => setShow(false)}
      >
        <Info size={13} className="cursor-help opacity-40 hover:opacity-70 transition-opacity"
          style={{ color: 'var(--text-tertiary)' }} />
      </span>
      {show && createPortal(
        <span
          className="fixed px-3 py-2 rounded-lg text-[11px] leading-relaxed shadow-lg pointer-events-none"
          style={{
            left: pos.x,
            top: pos.y,
            transform: 'translate(-50%, -100%)',
            background: 'var(--bg-base)',
            color: 'var(--text-secondary)',
            border: '1px solid var(--border-subtle)',
            zIndex: 9999,
          }}
        >
          {text}
          <span
            className="absolute left-1/2 -translate-x-1/2"
            style={{
              top: '100%',
              width: 0,
              height: 0,
              borderLeft: '5px solid transparent',
              borderRight: '5px solid transparent',
              borderTop: '5px solid var(--border-subtle)',
            }}
          />
        </span>,
        document.body
      )}
    </>
  );
}
