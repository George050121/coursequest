import type { Level } from '../api'

/** A student's level as words, in sentence case. */
export const levelNames: Record<Level, string> = { new_grad: 'New grad', software_engineer: 'Software engineer' }

/** The level a promotion leads to, or null at the top. */
export const nextLevel: Record<Level, Level | null> = { new_grad: 'software_engineer', software_engineer: null }
