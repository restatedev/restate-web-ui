import { IntrospectionConsole } from './console/IntrospectionConsole';

export const INTROSPECTION_QUERY_PARAM = 'query';

function Component() {
  return <IntrospectionConsole />;
}

export const introspection = { Component };
