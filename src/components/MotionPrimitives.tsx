import React from 'react';
import { motion } from 'motion/react';

/**
 * Shared restrained motion language for SIAKAD Presisi.
 * All durations stay within 110ms–260ms, animating compositor-only properties
 * (transform & opacity) with zero rubbery overshoot.
 */
export const MOTION_EASE_OUT = [0.22, 1, 0.36, 1] as const;
export const MOTION_EASE_IN = [0.4, 0, 1, 1] as const;

export const INDICATOR_SPRING = {
  type: 'spring' as const,
  stiffness: 460,
  damping: 36,
  mass: 0.72,
};

export const PAGE_TRANSITION_VARIANTS = {
  initial: (direction: number) => ({
    opacity: 0,
    x: direction === 0 ? 0 : direction > 0 ? 14 : -14,
    y: direction === 0 ? 6 : 0,
  }),
  animate: {
    opacity: 1,
    x: 0,
    y: 0,
    transition: {
      duration: 0.22,
      ease: MOTION_EASE_OUT,
    },
  },
  exit: (direction: number) => ({
    opacity: 0,
    x: direction === 0 ? 0 : direction > 0 ? -10 : 10,
    transition: {
      duration: 0.11,
      ease: MOTION_EASE_IN,
    },
  }),
};

export const SUBTAB_TRANSITION = {
  initial: { opacity: 0, y: 6 },
  animate: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.19, ease: MOTION_EASE_OUT },
  },
  exit: {
    opacity: 0,
    transition: { duration: 0.1, ease: MOTION_EASE_IN },
  },
};

export const DROPDOWN_MOTION = {
  initial: { opacity: 0, y: -4, scale: 0.99 },
  animate: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: { duration: 0.16, ease: MOTION_EASE_OUT },
  },
  exit: {
    opacity: 0,
    y: -4,
    scale: 0.99,
    transition: { duration: 0.12, ease: MOTION_EASE_IN },
  },
};

interface ModalOverlayProps {
  children: React.ReactNode;
  onBackdropClick?: () => void;
  overlayClassName?: string;
  panelClassName: string;
}

/**
 * Direct child of <AnimatePresence> that renders a smooth backdrop fade
 * and restrained dialog scale/lift on both open and close.
 */
export const ModalOverlay: React.FC<ModalOverlayProps> = ({
  children,
  onBackdropClick,
  overlayClassName = 'bg-slate-950/50 p-4',
  panelClassName,
}) => (
  <motion.div
    data-popup-overlay="true"
    initial={{ opacity: 0 }}
    animate={{ opacity: 1 }}
    exit={{ opacity: 0 }}
    transition={{ duration: 0.18, ease: MOTION_EASE_OUT }}
    onClick={onBackdropClick}
    className={`fixed inset-0 z-50 flex items-center justify-center backdrop-blur-xs ${overlayClassName}`}
  >
    <motion.div
      initial={{ opacity: 0, scale: 0.965, y: 10 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.975, y: 6 }}
      transition={{ duration: 0.2, ease: MOTION_EASE_OUT }}
      onClick={(e) => e.stopPropagation()}
      className={panelClassName}
    >
      {children}
    </motion.div>
  </motion.div>
);
