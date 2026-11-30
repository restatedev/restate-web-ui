import { describe, expect, it } from 'vitest';
import { uint8ArrayToUtf8OrByteArray } from './binary.js';

function encode(value: string | number[]) {
  return typeof value === 'string'
    ? Array.from(new TextEncoder().encode(value))
    : value;
}

describe('uint8ArrayToUtf8OrByteArray', () => {
  it.each([
    ['plain text', [0x61, 0x62]],
    ['a leading BOM', [0xef, 0xbb, 0xbf, 0x61]],
    ['only a BOM', [0xef, 0xbb, 0xbf]],
    ['multibyte text', [0xd0, 0xbf, 0xf0, 0x9f, 0x98, 0x80]],
    ['invalid UTF-8', [0xff, 0x61]],
    ['a truncated sequence', [0x61, 0xe2, 0x82]],
  ])('keeps the bytes of %s', (_, bytes) => {
    expect(encode(uint8ArrayToUtf8OrByteArray(new Uint8Array(bytes)))).toEqual(
      bytes,
    );
  });

  it('returns invalid UTF-8 as a byte array', () => {
    expect(uint8ArrayToUtf8OrByteArray(new Uint8Array([0xff]))).toEqual([0xff]);
  });
});
