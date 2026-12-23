import { JournalEntryV2 } from '@restate/data-access-admin-api-spec';
import { Button } from '@restate/ui-button';
import { DropdownSection } from '@restate/ui-dropdown';
import { Icon, IconName } from '@restate/ui-icons';
import { Popover, PopoverContent, PopoverTrigger } from '@restate/ui-popover';
import { Component, PropsWithChildren, ErrorInfo } from 'react';
import { tv } from '@restate/util-styles';

const errorStyles = tv({ base: 'flex h-full items-center pl-2' });
export class ErrorBoundary extends Component<
  PropsWithChildren<{
    entry?: JournalEntryV2;
    className?: string;
    onError?: () => void;
  }>,
  {
    hasError: boolean;
  }
> {
  constructor(props: PropsWithChildren<{ entry?: JournalEntryV2 }>) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(_: Error): {
    hasError: boolean;
  } {
    return { hasError: true };
  }

  override componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    this.props.onError?.();
    console.error('Error caught by ErrorBoundary: ', error, errorInfo);
  }

  override render() {
    if (this.state.hasError) {
      return (
        <div className={errorStyles({ className: this.props.className })}>
          <Popover>
            <PopoverTrigger>
              <Button variant="icon" className="font-sans text-xs text-danger">
                <Icon name={IconName.CircleX} size="xs" className="mr-1" />{' '}
                {this.props.entry?.type}
              </Button>
            </PopoverTrigger>
            <PopoverContent>
              <DropdownSection title="Error">
                <div className="px-4 py-2 text-sm text-danger">
                  Failed to display {this.props.entry?.category}:
                  {this.props.entry?.type} entry
                </div>
              </DropdownSection>
            </PopoverContent>
          </Popover>
        </div>
      );
    }

    return this.props.children;
  }
}
