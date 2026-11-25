import { z } from 'zod';

/** The game reads a script number as a 32-bit signed integer. */
const INT32_MIN = -(2 ** 31);
const INT32_MAX = 2 ** 31 - 1;

export const Int32 = z.number().int().min(INT32_MIN).max(INT32_MAX);
