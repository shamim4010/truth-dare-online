"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";

/**
 * Floating emoji reactions overlay. This component owns its state and
 * its socket listener: it used to live in the room page's state, so
 * every reaction (and its 2.6s removal) re-rendered the entire room
 * page — bottle board, chat, voice panel and all.
 */
export default function FloatingReactions({ socket }) {
  const [floating, setFloating] = useState([]);

  useEffect(() => {
    if (!socket) return undefined;
    const timers = new Set();
    const onReaction = (r) => {
      const id = Math.random().toString(36).slice(2);
      setFloating((f) => [...f.slice(-14), { id, ...r, left: 8 + Math.random() * 84 }]);
      const tm = setTimeout(() => {
        timers.delete(tm);
        setFloating((f) => f.filter((x) => x.id !== id));
      }, 2600);
      timers.add(tm);
    };
    socket.on("game:reaction", onReaction);
    return () => {
      socket.off("game:reaction", onReaction);
      timers.forEach((tm) => clearTimeout(tm));
    };
  }, [socket]);

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 top-0 z-40 overflow-hidden">
      <AnimatePresence>
        {floating.map((f) => (
          <motion.div
            key={f.id}
            initial={{ y: 80, opacity: 0, scale: 0.6 }}
            animate={{ y: -220, opacity: [0, 1, 1, 0], scale: 1.2 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 2.5, ease: "easeOut" }}
            className="absolute bottom-24 text-4xl"
            style={{ left: `${f.left}%` }}
          >
            {f.emoji}
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
