import { createHash } from 'node:crypto';
import { expect, test } from 'vitest';

import { correction, formatBits, qr, versionBits } from './qr';

test('QrEncoder_KnownVectors', () => {
  // The worked example "HELLO WORLD", 1-M: its data codewords and their correction.
  expect(
    correction([32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236, 17, 236, 17], 10),
  ).toEqual([196, 35, 39, 119, 235, 215, 231, 226, 93, 23]);
  // The tables of ISO/IEC 18004: format information of level M, version information.
  expect(formatBits(0).toString(2)).toBe('101010000010010');
  expect(formatBits(5).toString(2)).toBe('100000011001110');
  expect(versionBits(7).toString(2).padStart(18, '0')).toBe('000111110010010100');
  // A whole code, as read back by a decoder that is not ours (CoreImage of macOS), then kept.
  const code = qr(
    'otpauth://totp/Odin:ada%40example.test?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&issuer=Odin',
  );
  expect(code).toHaveLength(41);
  const drawn = code.map((row) => row.map(Number).join('')).join('\n');
  expect(createHash('sha256').update(drawn).digest('hex')).toBe(
    '60c6fa06fb05e55b02d1d4b7e56b5e68fb6240437ddab33d9a090005a3f68875',
  );
});

test('the size follows the length, and what does not fit is refused', () => {
  expect(qr('a')).toHaveLength(21);
  expect(qr('a'.repeat(15))).toHaveLength(25);
  expect(qr('a'.repeat(2331))).toHaveLength(177);
  expect(() => qr('a'.repeat(2332))).toThrow();
});
