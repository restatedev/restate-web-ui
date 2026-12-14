import { sessionObjectKey } from '@restate/features-virtual-objects-route';
import type { MetaFunction } from 'react-router';

export const meta: MetaFunction = ({ params }) => [
  {
    title: `Restate - Session Object - ${params.service ?? ''} / ${params.key ?? ''}`,
  },
];

export default sessionObjectKey.Component;
