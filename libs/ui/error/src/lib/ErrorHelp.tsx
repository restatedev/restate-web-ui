import { Link } from '@restate/ui-link';
import Markdown, { type Components } from 'react-markdown';

const COMPONENTS: Components = {
  a: ({ href, children }) => (
    <Link
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="text-current decoration-current/50 hover:decoration-current"
    >
      {children}
    </Link>
  ),
};

/** The Markdown `help` of an error code, with links that open the docs in a new tab. */
export function ErrorHelp({ children }: { children?: string }) {
  return <Markdown components={COMPONENTS}>{children}</Markdown>;
}
