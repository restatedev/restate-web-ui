import { describe, expect, it } from 'vitest';
import { getSDKVersion } from './SDK';

describe('getSDKVersion', () => {
  it('reads the language and version', () => {
    expect(getSDKVersion('restate-sdk-typescript/1.10.2')).toEqual({
      sdk: 'typescript',
      version: '1.10.2',
    });
    expect(getSDKVersion('restate-sdk-java/2.4.0_abc')).toEqual({
      sdk: 'java',
      version: '2.4.0',
    });
  });

  it('reads the language when the SDK reports no version', () => {
    expect(
      getSDKVersion('restate-sdk-typescript (@restatedev/actors)'),
    ).toEqual({ sdk: 'typescript', version: undefined });
  });

  it('ignores other servers', () => {
    expect(getSDKVersion('my-proxy/1.0')).toEqual({});
    expect(getSDKVersion()).toEqual({});
  });
});
