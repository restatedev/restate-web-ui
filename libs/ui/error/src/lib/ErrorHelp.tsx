import { Link } from '@restate/ui-link';
import Markdown, { type Components } from 'react-markdown';

const COMPONENTS: Components = {
  a: ({ href, children }) => (
    <Link
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      variant="inherit"
    >
      {children}
    </Link>
  ),
};

export function ErrorHelp({ children }: { children?: string }) {
  return <Markdown components={COMPONENTS}>{children}</Markdown>;
}
