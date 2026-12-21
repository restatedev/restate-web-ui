import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { IconName } from '@restate/ui-icons';
import {
  getSDKVersion,
  MiniSDK,
  SDK,
  sdkDisplayName,
  sdkIconName,
} from './SDK';

describe('getSDKVersion', () => {
  it.each([
    ['restate-sdk-typescript/1.10.2', 'typescript', '1.10.2'],
    ['restate-sdk-rust/0.13.0', 'rust', '0.13.0'],
    ['restate-sdk-python/0.12.0', 'python', '0.12.0'],
    ['restate-sdk-java/2.5.0_1a2b3c4', 'java', '2.5.0'],
    ['restate-sdk-kotlin/2.5.0', 'kotlin', '2.5.0'],
    ['restate-sdk-go/v0.20.0', 'go', '0.20.0'],
    ['restate-sdk-ruby/0.1.0', 'ruby', '0.1.0'],
    ['restate-sdk-swift/0.3.1', 'swift', '0.3.1'],
  ])('reads %s', (header, sdk, version) => {
    expect(getSDKVersion(header)).toEqual({ sdk, version });
  });

  it('keeps the SDK when the version is unknown', () => {
    expect(getSDKVersion('restate-sdk-go/unknown')).toEqual({
      sdk: 'go',
      version: undefined,
    });
  });

  it('returns nothing for a missing or foreign header', () => {
    expect(getSDKVersion(undefined)).toEqual({});
    expect(getSDKVersion('')).toEqual({});
    expect(getSDKVersion('nginx/1.25.3')).toEqual({});
  });
});

describe('sdkDisplayName', () => {
  it('names known SDKs', () => {
    expect(sdkDisplayName('ruby')).toBe('Ruby');
    expect(sdkDisplayName('typescript')).toBe('TypeScript');
  });

  it('capitalizes an SDK the UI does not know yet', () => {
    expect(sdkDisplayName('swift')).toBe('Swift');
  });
});

describe('sdkIconName', () => {
  it('has an icon for Ruby', () => {
    expect(sdkIconName('ruby')).toBe(IconName.Ruby);
  });

  it('has no icon for an SDK the UI does not know yet', () => {
    expect(sdkIconName('swift')).toBeUndefined();
  });
});

describe('SDK', () => {
  it('shows the Ruby SDK and its version', () => {
    render(<SDK lastAttemptServer="restate-sdk-ruby/0.1.0" />);
    expect(screen.getByText(/SDK\/ruby/)).toBeTruthy();
    expect(screen.getByText('0.1.0')).toBeTruthy();
  });
});

describe('MiniSDK', () => {
  it('shows an icon for an SDK the UI does not know yet', () => {
    const { container } = render(
      <MiniSDK sdkVersion="restate-sdk-swift/0.3.1" />,
    );
    expect(container.querySelector('svg')).toBeTruthy();
  });
});
