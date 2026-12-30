import { PageTitle } from '@restate/ui-layout';
import { IntrospectionConsole } from './console/IntrospectionConsole';

export const INTROSPECTION_QUERY_PARAM = 'query';

function Component() {
  return (
    <>
      <PageTitle name="Introspection" />
      <IntrospectionConsole />
    </>
  );
}

export const introspection = { Component };
