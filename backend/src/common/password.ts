import * as bcrypt from 'bcryptjs';
import { randomInt } from 'crypto';
import { AppError } from './app-error';

export const hashPassword = (plain: string) => bcrypt.hash(plain, 10);
export const verifyPassword = (plain: string, hash: string) => bcrypt.compare(plain, hash);

export function assertStrongPassword(p: string) {
  if (!p || p.length < 8 || !/[A-Za-z]/.test(p) || !/\d/.test(p)) throw new AppError('WEAK_PASSWORD', 422);
}

/** Easy-to-read temporary password, e.g. "Tea-4827-kpm". User must change it on first login. */
export function temporaryPassword(): string {
  const letters = 'abcdefghjkmnpqrstuvwxyz';
  const l = () => letters[randomInt(letters.length)];
  return `Tea-${randomInt(1000, 10000)}-${l()}${l()}${l()}`;
}
