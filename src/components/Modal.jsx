import React, { useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X } from 'lucide-react';

export default function Modal({ open, onClose, title, subtitle, maxWidth = 520, children }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          onClick={onClose}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 1000,
            background: 'rgba(12, 22, 36, 0.62)',
            backdropFilter: 'blur(6px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '1rem',
            overflowY: 'auto',
          }}
        >
          <motion.div
            initial={{ opacity: 0, y: 20, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.97 }}
            transition={{ type: 'spring', stiffness: 360, damping: 30 }}
            onClick={(e) => e.stopPropagation()}
            className="classic-card"
            style={{
              width: '100%',
              maxWidth: `${maxWidth}px`,
              maxHeight: '90vh',
              overflowY: 'auto',
              borderRadius: '22px',
              border: '1px solid rgba(196, 150, 58, 0.35)',
              boxShadow: '0 24px 60px rgba(10, 20, 34, 0.28)',
            }}
          >
            <div
              style={{
                padding: '1.15rem 1.35rem',
                borderBottom: '1px solid var(--border-warm)',
                display: 'flex',
                alignItems: 'flex-start',
                justifyContent: 'space-between',
                gap: '12px',
                background: 'linear-gradient(180deg, var(--surface-warm) 0%, var(--surface) 100%)',
              }}
            >
              <div>
                <h3 className="font-classic" style={{ margin: 0, fontSize: '1.45rem', color: 'var(--navy-deep)' }}>
                  {title}
                </h3>
                {subtitle && <p style={{ margin: '0.2rem 0 0', fontSize: '0.86rem', color: 'var(--muted)' }}>{subtitle}</p>}
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="إغلاق"
                style={{
                  background: 'var(--bg-ivory-soft)',
                  border: '1px solid var(--border-warm)',
                  borderRadius: '10px',
                  width: '34px',
                  height: '34px',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  color: 'var(--navy-deep)',
                  flexShrink: 0,
                }}
              >
                <X size={18} />
              </button>
            </div>
            <div style={{ padding: '1.35rem' }}>{children}</div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
