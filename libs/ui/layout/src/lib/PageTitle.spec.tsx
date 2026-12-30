import { render } from '@testing-library/react';
import { PageTitle, PageTitleProvider } from './PageTitle';

describe('PageTitle', () => {
  it('puts the page before the product', () => {
    render(<PageTitle name="Invocations" />);
    expect(document.title).toBe('Invocations · Restate');
  });

  it('puts the environment right after the name', () => {
    render(
      <PageTitleProvider product="Restate Cloud" environment="prod">
        <PageTitle name="Orders" kind="Service" />
      </PageTitleProvider>,
    );
    expect(document.title).toBe('Orders · prod · Service · Restate Cloud');
  });

  it('starts with the ID until the name is known', () => {
    const { rerender } = render(<PageTitle kind="Invocation" id="inv_1" />);
    expect(document.title).toBe('inv_1 · Invocation · Restate');
    rerender(<PageTitle name="Orders/checkout" kind="Invocation" id="inv_1" />);
    expect(document.title).toBe('Orders/checkout · Invocation inv_1 · Restate');
  });

  it('tells the same key in two scopes apart', () => {
    render(<PageTitle name="Cart/ann" scope="eu" kind="Virtual Object" />);
    expect(document.title).toBe(
      'Cart/ann · Scope eu · Virtual Object · Restate',
    );
  });
});
