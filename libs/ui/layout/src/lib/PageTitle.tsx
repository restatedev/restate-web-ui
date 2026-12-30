import { createContext, useContext, type PropsWithChildren } from 'react';

const PageTitleContext = createContext<{
  product: string;
  environment?: string;
}>({ product: 'Restate' });

export function PageTitleProvider({
  product,
  environment,
  children,
}: PropsWithChildren<{ product: string; environment?: string }>) {
  return (
    <PageTitleContext.Provider value={{ product, environment }}>
      {children}
    </PageTitleContext.Provider>
  );
}

export function PageTitle({
  name,
  scope,
  kind,
  id,
}: {
  name?: string;
  scope?: string;
  kind?: string;
  id?: string;
}) {
  const { product, environment } = useContext(PageTitleContext);
  return (
    <title>
      {[
        name || id,
        scope && `Scope ${scope}`,
        environment,
        name && id ? `${kind} ${id}` : kind,
        product,
      ]
        .filter(Boolean)
        .join(' · ')}
    </title>
  );
}
