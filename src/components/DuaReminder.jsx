import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';

// "ادعي لزعبوله يتخرج" — shows when the platform opens, then every 30 minutes while it stays open.
// The last time is saved so refreshing the page doesn't show it again right away.
const EVERY_MS = 30 * 60 * 1000;
const KEY = 'zabola_dua_last';

const lastShown = () => Number(localStorage.getItem(KEY) || 0);

export default function DuaReminder() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const check = () => {
      if (Date.now() - lastShown() >= EVERY_MS) {
        localStorage.setItem(KEY, String(Date.now()));
        setOpen(true);
      }
    };
    const first = setTimeout(check, 1200);
    const timer = setInterval(check, 60 * 1000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    const t = setTimeout(() => setOpen(false), 12000);
    return () => clearTimeout(t);
  }, [open]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={() => setOpen(false)}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 3000,
            background: 'rgba(10, 20, 35, 0.55)',
            backdropFilter: 'blur(3px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '1.5rem',
          }}
        >
          <motion.div
            initial={{ scale: 0.85, y: 20 }}
            animate={{ scale: 1, y: 0 }}
            exit={{ scale: 0.9, y: 10 }}
            transition={{ type: 'spring', stiffness: 260, damping: 20 }}
            onClick={(e) => e.stopPropagation()}
            dir="rtl"
            style={{
              width: 'min(420px, 100%)',
              textAlign: 'center',
              padding: '2rem 1.5rem 1.5rem',
              borderRadius: '22px',
              background: 'var(--surface, #fff)',
              border: '2px solid rgba(196, 150, 58, 0.6)',
              boxShadow: '0 20px 60px rgba(0,0,0,0.35)',
            }}
          >
            <motion.div
              animate={{ rotate: [0, -8, 8, -8, 0] }}
              transition={{ duration: 1.4, repeat: Infinity, repeatDelay: 1 }}
              style={{ fontSize: '3.4rem', lineHeight: 1 }}
            >
              🎓
            </motion.div>
            <h2 style={{ margin: '1rem 0 0.4rem', fontSize: '1.7rem', color: 'var(--navy-deep, #122338)', fontWeight: 900 }}>
              ادعي لزعبوله يتخرج 🤲
            </h2>
            <p style={{ margin: '0 0 1.3rem', color: 'var(--muted, #64748b)', fontWeight: 600 }}>دعوة صغيرة منك تفرق كتير ❤️</p>
            <button type="button" className="btn btn-primary" onClick={() => setOpen(false)} style={{ minWidth: '140px', justifyContent: 'center' }}>
              يا رب 🤲
            </button>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
