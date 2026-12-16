import { actorKey } from '@restate/features-virtual-objects-route';
import type { MetaFunction } from 'react-router';

export const meta: MetaFunction = ({ params }) => [
  {
    title: `Restate - Actor - ${params.service ?? ''} / ${params.key ?? ''}`,
  },
];

export default actorKey.Component;
